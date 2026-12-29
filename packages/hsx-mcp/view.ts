// @light-fp adapter -- renders the shared MCP Apps document
export const VIEW = {
  uri: "ui://hsx/view",
  name: "HSX view",
  mimeType: "text/html;profile=mcp-app",
};

/** Only the host supplies a tool result. The shared document holds no user data. */
export const viewDocument = (styles = ""): string =>
  `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>HSX view</title>
<style>${styles.replace(/<\/style/gi, "<\\/style")}
html, body { background: transparent }
body { margin: 0; display: flow-root; overflow-wrap: anywhere }</style>
</head><body><main></main><script>
const main = document.querySelector("main");
const send = (method, params = {}, id) =>
  parent.postMessage({ jsonrpc: "2.0", method, params, ...(id ? { id } : {}) }, "*");
let site;
let nextId = 2;
addEventListener("message", ({ source, data }) => {
  if (source !== parent || data?.jsonrpc !== "2.0") return;
  const { id, result, method, params } = data;
  const context = method === "ui/notifications/host-context-changed" ? params : result?.hostContext;
  if (context?.theme) document.documentElement.dataset.theme = context.theme;
  if (id === 1 && result) {
    send("ui/notifications/initialized");
    new ResizeObserver(() => {
      send("ui/notifications/size-changed", {
        width: document.body.offsetWidth, height: document.body.offsetHeight
      });
    }).observe(document.body);
  }
  if (method !== "ui/notifications/tool-result") return;
  const view = params._meta?.["hsx/view"];
  site = view?.origin;
  if (view) main.innerHTML = view.html;
  else main.textContent = params.content.filter(c => c.type === "text").map(c => c.text).join("\\n");
});
main.addEventListener("click", event => {
  const link = event.target.closest("a[href]");
  if (!link) return;
  event.preventDefault();
  if (!site) return;
  const url = URL.parse(link.getAttribute("href"), site);
  if (url && (url.protocol === "https:" || url.protocol === "http:")) {
    send("ui/open-link", { url: url.href }, nextId++);
  }
});
send("ui/initialize", {
  protocolVersion: "2026-01-26", appInfo: { name: "HSX", version: "1.0.0" }, appCapabilities: {}
}, 1);
</script></body></html>`;
