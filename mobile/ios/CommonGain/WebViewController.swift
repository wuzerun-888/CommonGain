import UIKit
import WebKit

/// 共盈 iOS 外壳（v0.1.0）。
///
/// 把 apps/commongain 的纯前端统一 APP 以 WKWebView 加载：网页资产由 sync-web.js 同步进
/// CommonGain/www/ 并作为文件夹资源打进 bundle。离线可用、不联网；localStorage 走默认
/// WKWebsiteDataStore 持久化；图片/昵称等 prompt、confirm 由原生弹窗承接；
/// 除本地文件外不打开任何外部链接。
final class WebViewController: UIViewController, WKUIDelegate, WKNavigationDelegate {

    static let backgroundColor = UIColor(red: 244 / 255, green: 245 / 255, blue: 241 / 255, alpha: 1)

    private var webView: WKWebView!

    override var preferredStatusBarStyle: UIStatusBarStyle { .darkContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Self.backgroundColor

        let config = WKWebViewConfiguration()
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.websiteDataStore = .default()

        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.backgroundColor = Self.backgroundColor
        webView.isOpaque = false
        webView.scrollView.backgroundColor = Self.backgroundColor
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsBackForwardNavigationGestures = false
        webView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor)
        ])

        loadBundledApp()
    }

    private func loadBundledApp() {
        guard let dir = Bundle.main.url(forResource: "www", withExtension: nil),
              let index = Bundle.main.url(forResource: "www/index", withExtension: "html") else {
            assertionFailure("www/index.html missing from app bundle")
            return
        }
        webView.loadFileURL(index, allowingReadAccessTo: dir)
    }

    // MARK: - JS 弹窗 → 原生弹窗

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = UIAlertController(title: "共盈", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "好", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = UIAlertController(title: "共盈", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "确定", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (String?) -> Void
    ) {
        let alert = UIAlertController(title: "共盈", message: prompt, preferredStyle: .alert)
        alert.addTextField { field in
            field.text = defaultText
            field.placeholder = "输入内容"
            field.clearButtonMode = .whileEditing
        }
        alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "确定", style: .default) { [weak alert] _ in
            completionHandler(alert?.textFields?.first?.text)
        })
        present(alert, animated: true)
    }

    // MARK: - 离线边界：只允许加载 bundle 内的本地文件

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        decisionHandler(url.isFileURL ? .allow : .cancel)
    }
}
