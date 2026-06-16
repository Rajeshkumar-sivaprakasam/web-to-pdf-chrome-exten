let tempStyleEl = null;
let overriddenElements = [];

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "ping") {
    sendResponse({ success: true });
    return true;
  } else if (request.action === "print") {
    runPrint(request.options)
      .then(() => sendResponse({ success: true }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  } else if (request.action === "prepare") {
    preparePage(request.options)
      .then((dims) => sendResponse({ success: true, ...dims }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  } else if (request.action === "cleanup") {
    cleanupPage();
    sendResponse({ success: true });
    return true;
  }
});

function applyOptimizations(options) {
  cleanupPage(); // Remove existing styles first

  const styleEl = document.createElement("style");
  styleEl.id = "pdf-extension-temp-styles";
  
  // Base rules: Always remove root margins/paddings to prevent rounding overflow (blank pages)
  let cssRules = `
    html, body {
      margin: 0 !important;
      padding: 0 !important;
    }
  `;

  if (options.cleanLayout) {
    // Hide sidebars, headers, navs, footers, toc
    cssRules += `
      header, footer, nav, aside, 
      .sidebar, #sidebar, .navigation, .navbar, .menu, 
      .aws-nav, .aws-header, #aws-nav, #aws-header,
      .left-nav, .right-nav, .toc, .table-of-contents,
      .simple-sidebar, #simple-sidebar, .workshop-sidebar,
      [role="navigation"], [role="banner"], [role="contentinfo"],
      .noprint, .no-print, .print-hidden,
      .left-sidebar-container, .left-menu, #left-menu {
        display: none !important;
        width: 0 !important;
        max-width: 0 !important;
      }
      
      main, article, .content, #content, .main-content, #main-content, .body-content,
      .main-layout, .content-layout, .page-content, .app-content, .workspace,
      [class*="main-content"], [class*="page-content"], [class*="app-content"] {
        margin-left: 0 !important;
        margin-right: 0 !important;
        margin-top: 0 !important;
        padding-left: 15px !important;
        padding-right: 15px !important;
        width: 100% !important;
        max-width: 100% !important;
        left: 0 !important;
        position: relative !important;
      }

      .app-container, .main-container, .wrapper, .layout-container,
      [class*="layout-wrapper"], [class*="app-wrapper"], [class*="page-wrapper"] {
        width: 100% !important;
        max-width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
        display: block !important;
      }
    `;
  }

  if (options.forceWhiteBg) {
    cssRules += `
      body, html, main, article, .content, div {
        background-color: #ffffff !important;
        color: #000000 !important;
      }
    `;
  }

  styleEl.textContent = cssRules;
  document.head.appendChild(styleEl);
  tempStyleEl = styleEl;

  // Force expand scrollable inner panels
  overrideScrollableContainers();
}

function overrideScrollableContainers() {
  overriddenElements = [];
  const allElements = document.querySelectorAll('*');
  
  allElements.forEach(el => {
    if (['SCRIPT', 'STYLE', 'HEAD', 'LINK', 'META'].includes(el.tagName)) return;

    const style = window.getComputedStyle(el);
    const overflowY = style.overflowY;
    const overflow = style.overflow;
    
    const isScrollable = (overflowY === 'auto' || overflowY === 'scroll' || 
                          overflow === 'auto' || overflow === 'scroll') &&
                         el.scrollHeight > el.clientHeight;
                         
    if (isScrollable) {
      const origHeight = el.style.height;
      const origMaxHeight = el.style.maxHeight;
      const origOverflow = el.style.overflow;
      const origOverflowY = el.style.overflowY;
      
      el.style.setProperty('height', 'auto', 'important');
      el.style.setProperty('max-height', 'none', 'important');
      el.style.setProperty('overflow', 'visible', 'important');
      el.style.setProperty('overflow-y', 'visible', 'important');
      
      overriddenElements.push({
        element: el,
        origHeight,
        origMaxHeight,
        origOverflow,
        origOverflowY
      });
    }
  });

  // Force document root scrolling to auto/visible
  document.documentElement.style.setProperty('height', 'auto', 'important');
  document.documentElement.style.setProperty('overflow', 'visible', 'important');
  document.body.style.setProperty('height', 'auto', 'important');
  document.body.style.setProperty('overflow', 'visible', 'important');
}

function cleanupPage() {
  // Restore original styling to elements
  overriddenElements.forEach(item => {
    const el = item.element;
    if (item.origHeight) el.style.height = item.origHeight; else el.style.removeProperty('height');
    if (item.origMaxHeight) el.style.maxHeight = item.origMaxHeight; else el.style.removeProperty('max-height');
    if (item.origOverflow) el.style.overflow = item.origOverflow; else el.style.removeProperty('overflow');
    if (item.origOverflowY) el.style.overflowY = item.origOverflowY; else el.style.removeProperty('overflow-y');
  });
  overriddenElements = [];

  document.documentElement.style.removeProperty('height');
  document.documentElement.style.removeProperty('overflow');
  document.body.style.removeProperty('height');
  document.body.style.removeProperty('overflow');

  // Remove optimization stylesheet
  const existing = document.getElementById("pdf-extension-temp-styles");
  if (existing) {
    existing.parentNode.removeChild(existing);
  }
  tempStyleEl = null;
}

async function runPrint(options) {
  applyOptimizations(options);
  await new Promise(r => setTimeout(r, 150));
  window.print();
  cleanupPage();
}

async function preparePage(options) {
  applyOptimizations(options);
  
  // Wait to allow style transitions/renders
  await new Promise(r => setTimeout(r, 200));

  // Perform smooth scrolling to trigger lazy images/contents
  await scrollToBottom();

  // Return the full dimensions of the document
  return {
    height: Math.max(
      document.documentElement.scrollHeight,
      document.body.scrollHeight
    ),
    width: Math.max(
      document.documentElement.scrollWidth,
      document.body.scrollWidth,
      window.innerWidth,
      1280 // Min width fallback
    )
  };
}

async function scrollToBottom() {
  const distance = 500;
  const delay = 40;
  const totalHeight = document.documentElement.scrollHeight;
  let scrolled = 0;

  while (scrolled < totalHeight) {
    window.scrollBy(0, distance);
    scrolled += distance;
    await new Promise(r => setTimeout(r, delay));
  }
  
  window.scrollTo(0, 0);
  await new Promise(r => setTimeout(r, 200));
}
