import AppKit
import Sparkle

// Only query metadata. Never install, launch the companion or register a Chrome host.
final class Observer: NSObject, SPUUpdaterDelegate {
    func updater(_ updater: SPUUpdater, didFindValidUpdate item: SUAppcastItem) {
        print("Found build", item.versionString)
        exit(item.versionString == CommandLine.arguments[1] ? 0 : 1)
    }

    func updaterDidNotFindUpdate(_ updater: SPUUpdater, error: Error) {
        print(error.localizedDescription)
        exit((error as NSError).code == 1001 ? 2 : 1)
    }

    func updater(_ updater: SPUUpdater, didAbortWithError error: Error) {
        print(error.localizedDescription)
        let underlying = (error as NSError).userInfo[NSUnderlyingErrorKey] as? NSError
        exit(underlying?.code == 3002 ? 3 : 1)
    }
}

let app = NSApplication.shared
let observer = Observer()
let driver = SPUStandardUserDriver(hostBundle: .main, delegate: nil)
let updater = SPUUpdater(hostBundle: .main, applicationBundle: .main, userDriver: driver, delegate: observer)
try updater.start()
updater.checkForUpdateInformation()
DispatchQueue.main.asyncAfter(deadline: .now() + 20) { exit(4) }
app.run()
