//
//  Language Reader — the screen that hosts the web reader.
//
//  What it adds to the page:
//    • a private address for the app's own files (lr://reader/…), so that the library kept in
//      the web view's storage stays in place between launches;
//    • speech with the system voices;
//    • files handed over by other apps ("Open in Language Reader");
//    • the share sheet for exported files, links that open in Safari, the colour around the page.
//
//  The page talks to this class through window.webkit.messageHandlers.lrNative (one-way) and
//  lrAsk (with an answer); see core/www/js/platform.js.
//
//  Licensed under GPL-3.0-or-later.
//

import AVFoundation
import UIKit
import WebKit

final class ReaderViewController: UIViewController {

    /// One window only (see Info.plist), so one screen for the whole app.
    static let shared = ReaderViewController()

    private static let scheme = "lr"
    private static let origin = "lr://reader"

    private var webView: WKWebView!
    private let speech = AVSpeechSynthesizer()
    private var lightContent = false

    /// Files received from other apps, by the id used in their lr://reader/incoming/<id> address.
    private var incoming: [String: URL] = [:]
    private var incomingNew: [[String: String]] = []
    private var incomingCount = 0
    /// Language packs being downloaded for the page, by the request that asked for them.
    private var remote: [ObjectIdentifier: URLSessionDataTask] = [:]

    override var preferredStatusBarStyle: UIStatusBarStyle {
        lightContent ? .lightContent : .darkContent
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0xDF / 255.0, green: 0xE5 / 255.0, blue: 0xE8 / 255.0, alpha: 1)

        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(self, forURLScheme: Self.scheme)
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.userContentController.add(self, name: "lrNative")
        configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "lrAsk")

        let web = WKWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsBackForwardNavigationGestures = false
        web.allowsLinkPreview = false
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        // The page fills the safe area; the strip around it takes the page's colour.
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: safe.topAnchor),
            web.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: safe.trailingAnchor)
        ])
        webView = web

        if let start = URL(string: Self.origin + "/index.html") {
            web.load(URLRequest(url: start))
        }
    }

    // MARK: - Called by the app

    /// A PDF or EPUB opened with the app. It is copied, because access to the original ends soon.
    func receive(file url: URL) {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }

        incomingCount += 1
        let id = "f\(incomingCount)"
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("incoming-\(id)", isDirectory: true)
        let copy = folder.appendingPathComponent(url.lastPathComponent)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            if FileManager.default.fileExists(atPath: copy.path) {
                try FileManager.default.removeItem(at: copy)
            }
            try FileManager.default.copyItem(at: url, to: copy)
        } catch {
            return
        }
        incoming[id] = copy
        incomingNew.append(["name": url.lastPathComponent, "url": Self.origin + "/incoming/" + id])
        run("window.LRNative&&window.LRNative.incoming()")
    }

    /// The app is leaving the foreground: let the page save what is pending.
    func pause() {
        run("window.LRNative&&window.LRNative.pause()")
        speech.stopSpeaking(at: .immediate)
    }

    // MARK: - Helpers

    private func run(_ script: String) {
        guard isViewLoaded, let web = webView else { return }
        web.evaluateJavaScript(script, completionHandler: nil)
    }

    private func openOutside(_ url: URL?) {
        guard let url = url, let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http" else { return }
        UIApplication.shared.open(url)
    }

    /// Returns "ok", or "missing" when the device has no voice for the language.
    private func speak(_ text: String, language: String, rate: Double) -> String {
        let short = String(language.prefix(2)).lowercased()
        let voice = AVSpeechSynthesisVoice(language: language)
            ?? AVSpeechSynthesisVoice.speechVoices().first { $0.language.lowercased().hasPrefix(short) }
        guard let chosen = voice, chosen.language.lowercased().hasPrefix(short) else { return "missing" }

        speech.stopSpeaking(at: .immediate)
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        try? session.setActive(true)

        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = chosen
        let wanted = Double(AVSpeechUtteranceDefaultSpeechRate) * rate
        utterance.rate = Float(min(Double(AVSpeechUtteranceMaximumSpeechRate), max(Double(AVSpeechUtteranceMinimumSpeechRate), wanted)))
        speech.speak(utterance)
        return "ok"
    }

    /// Offers an exported file (word list, backup) through the share sheet: Save to Files, AirDrop…
    private func share(name: String, base64: String) {
        guard let data = Data(base64Encoded: base64) else {
            run("window.LRNative&&window.LRNative.saved&&window.LRNative.saved(false)")
            return
        }
        let safeName = name.replacingOccurrences(of: "/", with: "-")
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(safeName.isEmpty ? "language-reader" : safeName)
        do {
            try data.write(to: file, options: .atomic)
        } catch {
            run("window.LRNative&&window.LRNative.saved&&window.LRNative.saved(false)")
            return
        }
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        sheet.completionWithItemsHandler = { [weak self] _, completed, _, _ in
            if completed { self?.run("window.LRNative&&window.LRNative.saved&&window.LRNative.saved(true)") }
        }
        if let popover = sheet.popoverPresentationController {
            popover.sourceView = view
            popover.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            popover.permittedArrowDirections = []
        }
        present(sheet, animated: true)
    }

    private func setChrome(color: String, dark: Bool) {
        var hex = color.trimmingCharacters(in: .whitespaces)
        if hex.hasPrefix("#") { hex.removeFirst() }
        guard hex.count == 6, let value = UInt32(hex, radix: 16) else { return }
        view.backgroundColor = UIColor(
            red: CGFloat((value >> 16) & 0xFF) / 255.0,
            green: CGFloat((value >> 8) & 0xFF) / 255.0,
            blue: CGFloat(value & 0xFF) / 255.0,
            alpha: 1)
        lightContent = dark
        setNeedsStatusBarAppearanceUpdate()
    }

    private static func mimeType(for pathExtension: String) -> String {
        switch pathExtension.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "webmanifest": return "application/manifest+json; charset=utf-8"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "woff2": return "font/woff2"
        case "txt": return "text/plain; charset=utf-8"
        case "wasm": return "application/wasm"
        default: return "application/octet-stream"
        }
    }
}

// MARK: - The app's own files: lr://reader/…

extension ReaderViewController: WKURLSchemeHandler {

    /// Language packs for offline translation are files of the project's releases on GitHub.
    private static func isPackAddress(_ url: URL) -> Bool {
        guard url.scheme == "https", url.host?.lowercased() == "github.com", !url.path.contains("..") else { return false }
        let parts = url.path.split(separator: "/")
        return parts.count == 6 && parts[2] == "releases" && parts[3] == "download"
    }

    /// lr://reader/remote?u=<address>: the page cannot read files of another site by itself, so the app
    /// downloads the language pack and hands it over.
    private func fetchRemote(for task: WKURLSchemeTask, pageURL: URL) {
        let wanted = URLComponents(url: pageURL, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "u" })?.value
        guard let text = wanted, let address = URL(string: text), Self.isPackAddress(address) else {
            if let refusal = HTTPURLResponse(url: pageURL, statusCode: 403, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/plain"]) {
                task.didReceive(refusal)
                task.didFinish()
            } else {
                task.didFailWithError(URLError(.badURL))
            }
            return
        }
        var request = URLRequest(url: address, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 90)
        request.setValue("application/octet-stream", forHTTPHeaderField: "Accept")
        let key = ObjectIdentifier(task)
        let download = URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            DispatchQueue.main.async {
                // A request the page has given up must not be answered any more.
                guard let self = self, self.remote.removeValue(forKey: key) != nil else { return }
                let status = (response as? HTTPURLResponse)?.statusCode ?? 502
                let body = data ?? Data()
                let headers = [
                    "Content-Type": "application/octet-stream",
                    "Content-Length": String(body.count),
                    "Cache-Control": "no-store"
                ]
                guard let answer = HTTPURLResponse(url: pageURL, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) else {
                    task.didFailWithError(URLError(.cannotParseResponse))
                    return
                }
                task.didReceive(answer)
                task.didReceive(body)
                task.didFinish()
            }
        }
        remote[key] = download
        download.resume()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }
        var path = url.path
        if path == "/remote" {
            fetchRemote(for: urlSchemeTask, pageURL: url)
            return
        }
        if path.isEmpty || path == "/" { path = "/index.html" }

        var file: URL?
        var type = "application/octet-stream"
        if path.hasPrefix("/incoming/") {
            file = incoming[String(path.dropFirst("/incoming/".count))]
        } else if !path.contains(".."), let www = Bundle.main.resourceURL?.appendingPathComponent("www", isDirectory: true) {
            let candidate = www.appendingPathComponent(String(path.dropFirst()))
            file = candidate
            type = Self.mimeType(for: candidate.pathExtension)
        }

        guard let found = file, let data = try? Data(contentsOf: found) else {
            if let response = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/plain"]) {
                urlSchemeTask.didReceive(response)
                urlSchemeTask.didFinish()
            } else {
                urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            }
            return
        }
        let headers = [
            "Content-Type": type,
            "Content-Length": String(data.count),
            "Cache-Control": "no-cache"
        ]
        guard let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) else {
            urlSchemeTask.didFailWithError(URLError(.cannotParseResponse))
            return
        }
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        // Files of the app are answered at once in start; only a pack download can still be running.
        if let download = remote.removeValue(forKey: ObjectIdentifier(urlSchemeTask)) {
            download.cancel()
        }
    }
}

// MARK: - Messages from the page

extension ReaderViewController: WKScriptMessageHandler, WKScriptMessageHandlerWithReply {

    /// window.webkit.messageHandlers.lrNative.postMessage({ cmd: … })
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let command = body["cmd"] as? String else { return }
        switch command {
        case "speak":
            _ = speak(body["text"] as? String ?? "", language: body["lang"] as? String ?? "en", rate: body["rate"] as? Double ?? 1)
        case "stop":
            speech.stopSpeaking(at: .immediate)
        case "open":
            openOutside(URL(string: body["url"] as? String ?? ""))
        case "save":
            share(name: body["name"] as? String ?? "language-reader", base64: body["data"] as? String ?? "")
        case "awake":
            UIApplication.shared.isIdleTimerDisabled = body["on"] as? Bool ?? false
        case "chrome":
            setChrome(color: body["color"] as? String ?? "", dark: body["dark"] as? Bool ?? false)
        default:
            break
        }
    }

    /// window.webkit.messageHandlers.lrAsk.postMessage({ cmd: … }) — the page waits for the answer.
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard let body = message.body as? [String: Any], let command = body["cmd"] as? String else {
            replyHandler(nil, nil)
            return
        }
        switch command {
        case "speak":
            replyHandler(speak(body["text"] as? String ?? "", language: body["lang"] as? String ?? "en", rate: body["rate"] as? Double ?? 1), nil)
        case "incoming":
            let list = incomingNew
            incomingNew = []
            replyHandler(list, nil)
        default:
            replyHandler(nil, nil)
        }
    }
}

// MARK: - The page never leaves the app

extension ReaderViewController: WKNavigationDelegate, WKUIDelegate {

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        if url.scheme == Self.scheme || url.scheme == "about" || url.scheme == "blob" {
            decisionHandler(.allow)
        } else {
            openOutside(url)
            decisionHandler(.cancel)
        }
    }

    /// Links that ask for a new window open in Safari.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        openOutside(navigationAction.request.url)
        return nil
    }

    /// If the system stops the page's process to free memory, load the app again; the book reopens where it was.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if let start = URL(string: Self.origin + "/index.html") {
            webView.load(URLRequest(url: start))
        }
    }
}
