// Test visuel de Lune avec WebKit (le moteur de Safari iPhone), sans navigateur.
// Usage : swift tools/webtest.swift <url> <steps.json> <dossier_captures>
// steps.json : [{"js": "code à exécuter", "wait": 800, "shot": "nom"}]
import AppKit
import WebKit

let args = CommandLine.arguments
guard args.count >= 4 else { print("usage: webtest url steps.json outdir"); exit(1) }
let url = URL(string: args[1])!
let steps = try! JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: args[2]))) as! [[String: Any]]
let outDir = URL(fileURLWithPath: args[3])
try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

class Runner: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
  let web: WKWebView
  let window: NSWindow
  var i = 0
  var logs: [String] = []
  override init() {
    let cfg = WKWebViewConfiguration()
    cfg.websiteDataStore = .nonPersistent()
    let uc = WKUserContentController()
    let hook = """
    window.__errs = [];
    window.addEventListener('error', e => { window.__errs.push('ERR ' + e.message + ' @' + (e.filename||'').split('/').pop() + ':' + e.lineno); window.webkit.messageHandlers.log.postMessage('ERR ' + e.message + ' @' + (e.filename||'').split('/').pop() + ':' + e.lineno); });
    window.addEventListener('unhandledrejection', e => { window.webkit.messageHandlers.log.postMessage('REJ ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)); });
    const _ce = console.error; console.error = (...a) => { window.webkit.messageHandlers.log.postMessage('console.error ' + a.map(String).join(' ')); _ce(...a); };
    """
    uc.addUserScript(WKUserScript(source: hook, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    cfg.userContentController = uc
    web = WKWebView(frame: NSRect(x: 0, y: 0, width: 390, height: 844), configuration: cfg)
    web.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 390, height: 844), styleMask: [.borderless], backing: .buffered, defer: false)
    window.level = .floating
    window.alphaValue = 0.01
    super.init()
    uc.add(self, name: "log")
    window.contentView = web
    window.orderFrontRegardless()
    web.navigationDelegate = self
  }
  func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) {
    let s = "\(m.body)"; logs.append(s); print("  [page] \(s)")
  }
  func webView(_ w: WKWebView, didFinish n: WKNavigation!) {
    DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { self.next() }
  }
  func next() {
    if i >= steps.count { print("FIN · erreurs page: \(logs.filter { $0.hasPrefix("ERR") || $0.hasPrefix("REJ") }.count)"); exit(0) }
    let st = steps[i]; i += 1
    let js = st["js"] as? String ?? ""
    let wait = (st["wait"] as? Double ?? 600) / 1000
    let run = {
      DispatchQueue.main.asyncAfter(deadline: .now() + wait) {
        if let name = st["shot"] as? String {
          let c = WKSnapshotConfiguration()
   self.web.takeSnapshot(with: c) { img, err in
     if let img = img, let tiff = img.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff), let png = rep.representation(using: .png, properties: [:]) {
       try? png.write(to: outDir.appendingPathComponent(name + ".png"))
       print("📸 \(name)")
     } else { print("snapshot fail \(String(describing: err))") }
     self.next()
          }
        } else { self.next() }
      }
    }
    if js.isEmpty { run(); return }
    web.evaluateJavaScript(js) { res, err in
      if let err = err { print("  JS error step \(self.i): \(err)") }
      if let res = res { print("  → \(res)") }
      run()
    }
  }
}

let r = Runner()
r.web.load(URLRequest(url: url))
DispatchQueue.main.asyncAfter(deadline: .now() + 120) { print("timeout"); exit(2) }
app.run()
