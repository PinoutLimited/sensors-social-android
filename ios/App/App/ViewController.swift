import Capacitor
import UIKit

/// Registers the app's own plugin (AlertsPlugin.swift); npm plugins are found by Capacitor itself.
class ViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(AlertsPlugin())
        bridge?.registerPluginInstance(LocalDevicesPlugin())
    }
}
