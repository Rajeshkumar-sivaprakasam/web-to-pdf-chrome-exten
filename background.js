chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "print_to_pdf_cdp") {
    generateCdpPdf(request.tabId, request.filename, request.height, request.width, request.options)
      .then((downloadId) => sendResponse({ success: true, downloadId }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true; // Keep message channel open for async response
  }
});

async function generateCdpPdf(tabId, filename, height, width, options) {
  return new Promise((resolve, reject) => {
    // Attach debugger to the tab
    chrome.debugger.attach({ tabId: tabId }, "1.3", async () => {
      if (chrome.runtime.lastError) {
        return reject(new Error("Failed to attach debugger: " + chrome.runtime.lastError.message));
      }

      try {
        // Force the page to emulate "screen" media instead of "print".
        // This prevents the page's native CSS @media print rules from hiding sidebars or altering layouts.
        chrome.debugger.sendCommand(
          { tabId: tabId },
          "Emulation.setEmulatedMedia",
          { media: "screen" },
          () => {
            if (chrome.runtime.lastError) {
              console.warn("Failed to set emulated media:", chrome.runtime.lastError.message);
            }

            // Convert page dimensions from px to inches (96 pixels = 1 inch)
            const widthInInches = width / 96;
            const heightInInches = height / 96;

            // Call the Chrome DevTools Protocol command
            chrome.debugger.sendCommand(
              { tabId: tabId },
              "Page.printToPDF",
              {
                printBackground: true,
                paperWidth: widthInInches,
                paperHeight: heightInInches,
                marginTop: 0,
                marginBottom: 0,
                marginLeft: 0,
                marginRight: 0,
                preferCSSPageSize: false,
                generateDocumentOutline: true
              },
              async (result) => {
                // Restore media emulation and detach
                chrome.debugger.sendCommand({ tabId: tabId }, "Emulation.setEmulatedMedia", { media: "" });
                chrome.debugger.detach({ tabId: tabId });

                if (chrome.runtime.lastError) {
                  return reject(new Error("CDP command failed: " + chrome.runtime.lastError.message));
                }

                if (!result || !result.data) {
                  return reject(new Error("No PDF data returned from DevTools."));
                }

                // Create a data URL from the base64-encoded PDF
                const pdfDataUrl = "data:application/pdf;base64," + result.data;

                // Start file download
                chrome.downloads.download(
                  {
                    url: pdfDataUrl,
                    filename: filename,
                    saveAs: true
                  },
                  (downloadId) => {
                    if (chrome.runtime.lastError) {
                      return reject(new Error("Download failed: " + chrome.runtime.lastError.message));
                    }
                    resolve(downloadId);
                  }
                );
              }
            );
          }
        );
      } catch (err) {
        chrome.debugger.detach({ tabId: tabId });
        reject(err);
      }
    });
  });
}
