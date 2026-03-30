import CoreGraphics
import Foundation

// Usage:
//   display-ctl get <displayID>           → JSON: {red, green, blue, gamma}
//   display-ctl set <displayID> <json>    → sets values from JSON
//   display-ctl list                      → lists external displays as JSON
//   display-ctl reset <displayID>         → resets to defaults

let args = CommandLine.arguments

func listDisplays() {
    var count: UInt32 = 0
    CGGetActiveDisplayList(0, nil, &count)
    var ids = [CGDirectDisplayID](repeating: 0, count: Int(count))
    CGGetActiveDisplayList(count, &ids, &count)

    var displays: [[String: Any]] = []
    for id in ids {
        if CGDisplayIsBuiltin(id) != 0 { continue }
        displays.append([
            "id": Int(id),
            "width": CGDisplayPixelsWide(id),
            "height": CGDisplayPixelsHigh(id),
        ])
    }
    let data = try! JSONSerialization.data(withJSONObject: displays)
    print(String(data: data, encoding: .utf8)!)
}

func getValues(_ displayID: CGDirectDisplayID) {
    var rMin: CGGammaValue = 0, rMax: CGGammaValue = 0, rG: CGGammaValue = 0
    var gMin: CGGammaValue = 0, gMax: CGGammaValue = 0, gG: CGGammaValue = 0
    var bMin: CGGammaValue = 0, bMax: CGGammaValue = 0, bG: CGGammaValue = 0
    CGGetDisplayTransferByFormula(displayID, &rMin, &rMax, &rG, &gMin, &gMax, &gG, &bMin, &bMax, &bG)

    let result: [String: Any] = [
        "red": round(Double(rMax) * 100),
        "green": round(Double(gMax) * 100),
        "blue": round(Double(bMax) * 100),
        "gamma": round(Double(rG) * 100) / 100,
    ]
    let data = try! JSONSerialization.data(withJSONObject: result)
    print(String(data: data, encoding: .utf8)!)
}

func setValues(_ displayID: CGDirectDisplayID, _ json: String) {
    guard let data = json.data(using: .utf8),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
        fputs("error: invalid JSON\n", stderr)
        exit(1)
    }

    // Read current values as defaults
    var rMin: CGGammaValue = 0, rMax: CGGammaValue = 0, rG: CGGammaValue = 0
    var gMin: CGGammaValue = 0, gMax: CGGammaValue = 0, gG: CGGammaValue = 0
    var bMin: CGGammaValue = 0, bMax: CGGammaValue = 0, bG: CGGammaValue = 0
    CGGetDisplayTransferByFormula(displayID, &rMin, &rMax, &rG, &gMin, &gMax, &gG, &bMin, &bMax, &bG)

    if let v = obj["red"] as? Double { rMax = CGGammaValue(v / 100.0) }
    if let v = obj["green"] as? Double { gMax = CGGammaValue(v / 100.0) }
    if let v = obj["blue"] as? Double { bMax = CGGammaValue(v / 100.0) }
    if let v = obj["gamma"] as? Double {
        rG = CGGammaValue(v)
        gG = CGGammaValue(v)
        bG = CGGammaValue(v)
    }

    let err = CGSetDisplayTransferByFormula(displayID, 0, rMax, rG, 0, gMax, gG, 0, bMax, bG)
    if err.rawValue != 0 {
        fputs("error: CGSetDisplayTransferByFormula returned \(err.rawValue)\n", stderr)
        exit(1)
    }
    getValues(displayID)
}

func resetDisplay(_ displayID: CGDirectDisplayID) {
    CGSetDisplayTransferByFormula(displayID, 0, 1.0, 1.0, 0, 1.0, 1.0, 0, 1.0, 1.0)
    getValues(displayID)
}

guard args.count >= 2 else {
    fputs("Usage: display-ctl [list|get|set|reset] ...\n", stderr)
    exit(1)
}

switch args[1] {
case "list":
    listDisplays()
case "get":
    guard args.count >= 3, let id = UInt32(args[2]) else { fputs("Usage: display-ctl get <id>\n", stderr); exit(1) }
    getValues(id)
case "set":
    guard args.count >= 4, let id = UInt32(args[2]) else { fputs("Usage: display-ctl set <id> '<json>'\n", stderr); exit(1) }
    setValues(id, args[3])
case "reset":
    guard args.count >= 3, let id = UInt32(args[2]) else { fputs("Usage: display-ctl reset <id>\n", stderr); exit(1) }
    resetDisplay(id)
default:
    fputs("Unknown command: \(args[1])\n", stderr)
    exit(1)
}
