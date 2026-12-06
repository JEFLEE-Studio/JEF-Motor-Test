import AppKit
import Darwin
import Foundation
import Security

func keychain(_ action: String, account: String) -> Int32 {
    guard account.count == 64, account.allSatisfy({ "0123456789abcdef".contains($0) }) else { return 2 }
    let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "studio.jeflee.motor-test",
        kSecAttrAccount as String: account
    ]
    switch action {
    case "load":
        var search = query
        search[kSecReturnData as String] = true
        search[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(search as CFDictionary, &result)
        if status == errSecItemNotFound { return 3 }
        guard status == errSecSuccess, let data = result as? Data else { return 1 }
        FileHandle.standardOutput.write(data)
        return 0
    case "save":
        var data = Data()
        while data.count <= 65536 {
            let chunk = FileHandle.standardInput.readData(ofLength: min(8192, 65537 - data.count))
            if chunk.isEmpty { break }
            data.append(chunk)
        }
        guard !data.isEmpty && data.count <= 65536 else { return 2 }
        let fields = [kSecValueData as String: data]
        let status = SecItemUpdate(query as CFDictionary, fields as CFDictionary)
        if status == errSecItemNotFound {
            var item = query
            item[kSecValueData as String] = data
            return SecItemAdd(item as CFDictionary, nil) == errSecSuccess ? 0 : 1
        }
        return status == errSecSuccess ? 0 : 1
    case "clear":
        let status = SecItemDelete(query as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound ? 0 : 1
    default: return 2
    }
}

func startServer(data: URL, stdout: Any, keychain: Bool = true) throws -> Process {
    guard let resources = Bundle.main.resourceURL, let launcher = Bundle.main.executableURL else {
        throw CocoaError(.fileNoSuchFile)
    }
    try FileManager.default.createDirectory(at: data, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    let server = Process()
    server.executableURL = resources.appendingPathComponent("node")
    server.currentDirectoryURL = resources.appendingPathComponent("app", isDirectory: true)
    server.arguments = ["server.mjs"]
    var env = ProcessInfo.processInfo.environment
    for name in ["NODE_OPTIONS", "NODE_PATH", "MOTOR_TEST_DESKTOP_TOKEN"] { env.removeValue(forKey: name) }
    env["MOTOR_TEST_DATA_DIR"] = data.path
    env["MOTOR_TEST_PORT"] = "0"
    env["MOTOR_TEST_PRINT_PORT"] = "1"
    env["MOTOR_TEST_PARENT_PID"] = String(getpid())
    env["MOTOR_TEST_KEYCHAIN_HELPER"] = keychain ? launcher.path : nil
    server.environment = env
    server.standardOutput = stdout
    server.standardError = FileHandle.nullDevice
    try server.run()
    return server
}

@MainActor final class Launcher: NSObject, NSApplicationDelegate {
    private var server: Process?
    private var status: NSStatusItem?
    private var address: URL?

    func applicationDidFinishLaunching(_ notification: Notification) {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        item.button?.title = "JEF 电机"
        let menu = NSMenu()
        let show = NSMenuItem(title: "打开电机面板", action: #selector(openBrowser), keyEquivalent: "")
        show.target = self
        menu.addItem(show)
        menu.addItem(.separator())
        menu.addItem(withTitle: "退出 JEF 电机测试", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        item.menu = menu
        status = item
        do {
            let support = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            let data = support.appendingPathComponent("JEF Motor Test", isDirectory: true)
            let output = Pipe()
            server = try startServer(data: data, stdout: output)
            let read = output.fileHandleForReading
            Task.detached { [weak self] in
                var bytes = Data()
                while bytes.count < 8 {
                    let char = read.readData(ofLength: 1)
                    if char.isEmpty || char.first == 10 { break }
                    bytes.append(char)
                }
                let port = String(data: bytes, encoding: .ascii).flatMap { Int($0) }
                await self?.receive(port: port)
            }
            Task {
                try? await Task.sleep(nanoseconds: 10_000_000_000)
                if address == nil { fail() }
            }
        } catch { fail() }
    }

    private func receive(port: Int?) {
        guard let port, (1...65535).contains(port), server?.isRunning == true else { fail(); return }
        address = URL(string: "http://127.0.0.1:\(port)/")
        openBrowser()
    }

    @objc func openBrowser() {
        if let address, server?.isRunning == true { NSWorkspace.shared.open(address) }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        openBrowser()
        return false
    }

    func applicationWillTerminate(_ notification: Notification) {
        if server?.isRunning == true { server?.terminate() }
    }

    private func fail() {
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = "JEF 电机测试无法启动"
        alert.informativeText = "请确认 macOS 版本及芯片类型与下载包匹配。"
        alert.runModal()
        NSApp.terminate(nil)
    }
}

let args = CommandLine.arguments
if args.count == 4 && args[1] == "--motor-keychain" {
    exit(keychain(args[2], account: args[3]))
} else if args.count == 3 && args[1] == "--serve-for-test" {
    let worker = try startServer(data: URL(fileURLWithPath: args[2]), stdout: FileHandle.standardOutput, keychain: false)
    worker.waitUntilExit()
    exit(worker.terminationStatus)
} else if args.count == 2 && args[1] == "--version" {
    print(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")
} else {
    MainActor.assumeIsolated {
        let app = NSApplication.shared
        let delegate = Launcher()
        app.delegate = delegate
        app.setActivationPolicy(.accessory)
        app.run()
    }
}
