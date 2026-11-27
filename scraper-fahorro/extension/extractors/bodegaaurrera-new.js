(function () {
  const { absoluteUrl, cleanText, dedupeProducts, firstImage, firstLink, truncate } = window.DomExtractor.helpers;

  function queryAllSafe(selector) {
    try {
      return Array.from(document.querySelectorAll(selector));
    } catch (_error) {
      return [];
    }
  }

  function looksLikeNewBodegaProduct(element) {
    if (!element) return false;

    const hasId = Boolean(element.getAttribute("data-item-id") || element.getAttribute("data-dca-id"));
    const hasTileTestId = /^product-tile-/i.test(element.getAttribute("data-testid") || "");
    const hasProductLink = Boolean(element.querySelector("a[href*='/ip/']"));
    const hasTitle = Boolean(element.querySelector("[data-automation-id='product-title'], a[href*='/ip/'] h3, img[alt]"));
    const hasPrice = Boolean(element.querySelector("[data-automation-id='product-price']"));

    return (hasTileTestId || hasId || hasProductLink) && hasTitle && hasPrice;
  }

  function collectCandidates() {
    const selectors = [
      "div[role='group'][data-item-id][data-testid^='product-tile-']",
      "div[role='group'][data-item-id]",
      "div[role='group'][data-dca-id]",
      "[data-testid^='product-tile-']",
      "[data-item-id]:has(a[href*='/ip/'])",
      "div:has(a[href*='/ip/']):has([data-automation-id='product-price'])"
    ];
    const candidates = new Set();

    for (const selector of selectors) {
      queryAllSafe(selector).forEach((element) => {
        if (looksLikeNewBodegaProduct(element)) {
          candidates.add(element);
        }
      });
    }

    return Array.from(candidates);
  }

  function getName(container) {
    const title = container.querySelector("[data-automation-id='product-title']");
    const titleText = cleanText(title && (title.innerText || title.textContent));
    if (titleText) return titleText;

    const heading = container.querySelector("a[href*='/ip/'] h3");
    const headingText = cleanText(heading && (heading.innerText || heading.textContent));
    if (headingText) return headingText;

    const img = container.querySelector("img[alt]");
    return cleanText(img && img.getAttribute("alt"));
  }

  function getSku(container) {
    const attrs = ["data-item-id", "data-dca-guid", "data-dca-id"];
    for (const attr of attrs) {
      const value = cleanText(container.getAttribute(attr));
      if (value) return value;
    }

    const idElement = container.querySelector("[data-id], [data-item-id], [data-dca-guid], [data-dca-id], a[link-identifier]");
    if (idElement) {
      const childAttrs = ["data-id", "data-item-id", "data-dca-guid", "data-dca-id", "link-identifier"];
      for (const attr of childAttrs) {
        const value = cleanText(idElement.getAttribute(attr));
        if (value) return value;
      }
    }

    const link = firstLink(container);
    const match = link.match(/\/ip\/(?:[^/]+\/)?([0-9A-Za-z_-]+)(?:[/?#]|$)/i);
    return match ? match[1] : "";
  }

  function getImage(container) {
    const img = container.querySelector("img[data-testid='productTileImage']") || container.querySelector("img");
    if (!img) return firstImage(container);

    const src = img.getAttribute("src");
    const srcset = img.getAttribute("srcset");
    const firstSrcsetUrl = srcset && srcset.split(",")[0].trim().split(/\s+/)[0];
    return absoluteUrl(src || firstSrcsetUrl);
  }

  function extractPriceText(value) {
    const text = cleanText(value);
    const match = text.match(/\$\s?[\d,.]+(?:\s?(?:\/\s?[A-Za-z]+|[A-Za-z.]+))?/);
    return match ? cleanText(match[0].replace(/\s+/g, "")) : "";
  }

  function extractPrices(container) {
    const priceContainer = container.querySelector("[data-automation-id='product-price']");
    if (!priceContainer) {
      return { price: "", oldPrice: "" };
    }

    const labelText = cleanText(priceContainer.innerText || priceContainer.textContent);
    const currentMatch = labelText.match(/precio actual\s*(\$\s?[\d,.]+(?:\s?(?:\/\s?[A-Za-z]+|[A-Za-z.]+))?)/i);
    const oldMatch = labelText.match(/antes\s*(\$\s?[\d,.]+(?:\s?(?:\/\s?[A-Za-z]+|[A-Za-z.]+))?)/i);
    const visiblePrice = extractPriceText(priceContainer.querySelector("[aria-hidden='true']") && priceContainer.querySelector("[aria-hidden='true']").textContent);
    const strike = extractPriceText(priceContainer.querySelector(".strike") && priceContainer.querySelector(".strike").textContent);

    return {
      price: extractPriceText(currentMatch && currentMatch[1]) || visiblePrice,
      oldPrice: extractPriceText(oldMatch && oldMatch[1]) || strike
    };
  }

  function extractProduct(container) {
    const prices = extractPrices(container);
    const product = {
      name: getName(container),
      price: prices.price,
      oldPrice: prices.oldPrice,
      image: getImage(container),
      link: firstLink(container),
      sku: getSku(container),
      rawText: truncate(cleanText(container.innerText || container.textContent), 1000)
    };

    if (!product.name && !product.price && !product.link) {
      return null;
    }

    return product;
  }

  function isGenericStoreBannerText(text) {
    const normalized = cleanText(text)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    return !normalized
      || normalized.includes("como quieres tus articulos")
      || normalized.includes("elige como quieres")
      || normalized.includes("entrega a domicilio")
      || normalized.includes("recoger en tienda");
  }

  function extractStoreName() {
    const selectors = [
      "#intent-banner-section span[data-sensitivity='medium']",
      "#intent-banner-section .mw-none-m.truncate",
      "#intent-banner-section > button > div > div.items-center.content-start.items-start.flex-auto.flex-none-m.tl > div > div:nth-child(2) > div.db-m.dn.db-m > div span",
      "[data-automation-id*='store' i] span",
      "[data-testid*='store' i] span",
      "#intent-banner-section button span",
      "button[aria-label*='tienda' i]",
      "button[aria-label*='recibir' i]"
    ];

    for (const selector of selectors) {
      const storeElement = document.querySelector(selector);
      const text = cleanText(
        storeElement && (
          storeElement.innerText
          || storeElement.textContent
          || storeElement.getAttribute("aria-label")
        )
      );
      if (text && !isGenericStoreBannerText(text)) return text;
    }

    return "";
  }

  function extract() {
    const candidates = collectCandidates();
    const products = dedupeProducts(candidates.map(extractProduct).filter(Boolean));
    const storeName = extractStoreName();

    return {
      extractor: "bodegaaurrera_new",
      Tienda: storeName,
      products,
      debug: {
        tienda: storeName,
        totalProductCandidates: candidates.length,
        totalProductsExtracted: products.length
      }
    };
  }

  window.DomExtractor.registerExtractor({
    id: "bodegaaurrera_new",
    domains: ["bodegaaurrera.com.mx", "www.bodegaaurrera.com.mx"],
    extract,
    collectCandidates
  });
})();
