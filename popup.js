document.getElementById("btnPrint").addEventListener("click", () => {
  runNativePrint();
});

document.getElementById("btnDownload").addEventListener("click", () => {
  runCdpDownload();
});

async function runNativePrint() {
  showStatus("Opening native print dialog...", false);
  try {
    const tab = await getActiveTab();
    if (!tab) return;

    await ensureContentScriptInjected(tab.id);

    const options = getOptions();
    chrome.tabs.sendMessage(tab.id, { action: "print", options }, (res) => {
      if (chrome.runtime.lastError) {
        showStatus("Error: " + chrome.runtime.lastError.message, true);
      } else {
        showStatus("Done!");
        hideStatusAfter(2000);
      }
    });
  } catch (err) {
    showStatus("Error: " + err.message, true);
  }
}

async function runCdpDownload() {
  showStatus("Scanning page dimensions...", false);
  try {
    const tab = await getActiveTab();
    if (!tab) return;

    await ensureContentScriptInjected(tab.id);

    const options = getOptions();
    const filename = getCombinedFilename(tab.title, tab.url);

    // Step 1: Tell content script to prepare page layout and calculate document height
    chrome.tabs.sendMessage(tab.id, { action: "prepare", options }, async (prepareResponse) => {
      if (chrome.runtime.lastError) {
        showStatus("Preparation failed: " + chrome.runtime.lastError.message, true);
        return;
      }

      if (!prepareResponse || !prepareResponse.success) {
        showStatus("Preparation failed: " + (prepareResponse?.error || "Unknown error"), true);
        return;
      }

      const height = prepareResponse.height + 80; // Safety buffer to prevent blank trailing pages
      const width = prepareResponse.width;
      showStatus("Generating PDF (using DevTools engine)...", false);

      // Step 2: Request the background script to print via the debugger API
      chrome.runtime.sendMessage(
        {
          action: "print_to_pdf_cdp",
          tabId: tab.id,
          filename: filename,
          height: height,
          width: width,
          options: options
        },
        (bgResponse) => {
          // Step 3: Always clean up styles on the page
          chrome.tabs.sendMessage(tab.id, { action: "cleanup" });

          if (chrome.runtime.lastError) {
            showStatus("Generation failed: " + chrome.runtime.lastError.message, true);
          } else if (bgResponse && bgResponse.success) {
            showStatus("PDF successfully created!", false);
            hideStatusAfter(3000);
          } else {
            showStatus("Generation failed: " + (bgResponse?.error || "Unknown error"), true);
          }
        }
      );
    });
  } catch (err) {
    showStatus("Error: " + err.message, true);
  }
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) {
    showStatus("No active tab found.", true);
    return null;
  }
  return tab;
}

function getOptions() {
  return {
    cleanLayout: document.getElementById("cleanLayout").checked,
    forceWhiteBg: document.getElementById("forceWhiteBg").checked
  };
}

function getCombinedFilename(title, urlString) {
  try {
    // 1. Clean the page title (replace special characters with underscores)
    const cleanTitle = (title || "")
      .trim()
      .replace(/[^a-z0-9]/gi, '_')
      .replace(/_{2,}/g, '_')
      .toLowerCase();

    // 2. Extract description from URL path
    const url = new URL(urlString);
    const pathSegments = url.pathname.split('/').filter(Boolean);
    
    // Check for workshop keyword
    const workshopIdx = pathSegments.indexOf('workshop');
    let nameSegments = [];
    if (workshopIdx !== -1 && workshopIdx < pathSegments.length - 1) {
      nameSegments = pathSegments.slice(workshopIdx + 1);
    } else {
      if (pathSegments.length >= 1) {
        nameSegments = [pathSegments[pathSegments.length - 1]];
      } else {
        nameSegments = [];
      }
    }

    const cleanPath = nameSegments
      .join('-')
      .replace(/[^a-z0-9-]/gi, '_')
      .toLowerCase();

    // 3. Combine: <Title>-<Path>.pdf
    let finalName = "";
    if (cleanTitle && cleanPath) {
      const normalizedTitle = cleanTitle.replace(/_/g, '-');
      // If path content is already in the title, don't duplicate it
      if (normalizedTitle.includes(cleanPath)) {
        finalName = cleanTitle;
      } else {
        finalName = `${cleanTitle}-${cleanPath}`;
      }
    } else {
      finalName = cleanTitle || cleanPath || "webpage";
    }

    return `${finalName}.pdf`;
  } catch (e) {
    return `webpage.pdf`;
  }
}

async function ensureContentScriptInjected(tabId) {
  try {
    await new Promise((resolve, reject) => {
      chrome.tabs.sendMessage(tabId, { action: "ping" }, (res) => {
        if (chrome.runtime.lastError) {
          reject(chrome.runtime.lastError);
        } else {
          resolve(res);
        }
      });
    });
  } catch (e) {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"]
    });
  }
}

function showStatus(msg, isError = false) {
  const statusEl = document.getElementById("status");
  statusEl.textContent = msg;
  statusEl.style.color = isError ? "#f87171" : "#06b6d4";
  statusEl.style.display = "block";
}

function hideStatusAfter(ms) {
  setTimeout(() => {
    document.getElementById("status").style.display = "none";
  }, ms);
}
