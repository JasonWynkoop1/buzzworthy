import SwiftUI
import UIKit
import CoreText
import CoreImage.CIFilterBuiltins

// Warm gold headlines, a deep navy studio, and aqua for live play.
enum Theme {
    static let ink = Color(hex: "#0B0E1C")
    static let stage = Color(hex: "#191831")
    static let surface = Color(hex: "#181E36")
    static let surface2 = Color(hex: "#272D4C")
    static let line = Color.white.opacity(0.15)
    static let text = Color(hex: "#F9F2E5")
    static let muted = Color(hex: "#B7BDD3")
    static let yellow = Color(hex: "#F1CB85")
    static let coral = Color(hex: "#FF8EAA")
    static let mint = Color(hex: "#82E4DA")
    static let good = mint
    static let bad = coral

    /// Quiet category keys; clue values stay gold on all six columns.
    static let columns: [Color] = ["#AFA4F7", "#F1CB85", "#A3C9F2", "#85D1BC", "#99AFED", "#C5ABDE"].map { Color(hex: $0) }
    static func column(_ i: Int) -> Color { columns[((i % columns.count) + columns.count) % columns.count] }
    static let panelGradient = LinearGradient(colors: [surface2, surface, ink], startPoint: .topLeading, endPoint: .bottomTrailing)

    private static let fontsLoaded: Bool = {
        for name in ["Unbounded-Black", "Unbounded-Bold", "Outfit-Regular", "Outfit-SemiBold", "Outfit-ExtraBold"] {
            if let url = Bundle.main.url(forResource: name, withExtension: "ttf") {
                CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
            }
        }
        return UIFont(name: "Unbounded-Black", size: 20) != nil && UIFont(name: "Outfit-Regular", size: 20) != nil
    }()

    /// Chunky display type: names, money, big titles.
    static func display(_ size: CGFloat) -> Font {
        fontsLoaded ? .custom("Unbounded-Black", fixedSize: size) : .system(size: size, weight: .black, design: .rounded)
    }
    static func title(_ size: CGFloat) -> Font {
        fontsLoaded ? .custom("Unbounded-Bold", fixedSize: size) : .system(size: size, weight: .bold, design: .rounded)
    }
    /// Clues, labels and everything else.
    static func body(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
        guard fontsLoaded else { return .system(size: size, weight: weight) }
        let name: String
        if weight == .regular || weight == .light || weight == .thin || weight == .ultraLight {
            name = "Outfit-Regular"
        } else if weight == .medium || weight == .semibold {
            name = "Outfit-SemiBold"
        } else {
            name = "Outfit-ExtraBold"
        }
        return .custom(name, fixedSize: size)
    }
}

extension Color {
    init(hex: String) {
        var s = hex.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        var v: UInt64 = 0
        Scanner(string: s).scanHexInt64(&v)
        self.init(red: Double((v >> 16) & 0xff) / 255, green: Double((v >> 8) & 0xff) / 255, blue: Double(v & 0xff) / 255)
    }
}

/// A quiet studio backdrop with a single cool key light and a warm edge light.
struct StageBackground: View {
    var body: some View {
        ZStack {
            LinearGradient(colors: [Theme.stage, Theme.ink], startPoint: .topLeading, endPoint: .bottomTrailing)
            RadialGradient(colors: [Theme.column(0).opacity(0.16), .clear], center: .topLeading, startRadius: 0, endRadius: 920)
            RadialGradient(colors: [Theme.yellow.opacity(0.09), .clear], center: .bottomTrailing, startRadius: 0, endRadius: 730)
        }
        .ignoresSafeArea()
        .accessibilityHidden(true)
    }
}

/// A reusable panel for the lobby, clue desk and reveal cards.
struct BroadcastPanel: ViewModifier {
    var accent: Color = Theme.line
    var radius: CGFloat = 26

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius)
        content
            .background(Theme.panelGradient, in: shape)
            .overlay(shape.strokeBorder(accent, lineWidth: 1.5).allowsHitTesting(false))
            .shadow(color: Theme.ink.opacity(0.46), radius: 18, y: 9)
    }
}

/// Small all-caps label.
struct Eyebrow: View {
    let text: String
    var color: Color = Theme.muted
    var size: CGFloat = 22
    var body: some View {
        Text(text.uppercased())
            .font(Theme.body(size, .heavy))
            .kerning(size * 0.14)
            .foregroundColor(color)
    }
}

/// A player's colored circle with their first letter.
struct Avatar: View {
    let name: String
    let color: Color
    var size: CGFloat = 48
    var body: some View {
        Circle()
            .fill(color)
            .frame(width: size, height: size)
            .overlay(
                Text(String(name.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased())
                    .font(Theme.display(size * 0.44))
                    .foregroundColor(Theme.ink)
            )
    }
}

/// Four high-contrast room-code tiles.
struct CodeTiles: View {
    let code: String
    var size: CGFloat = 96
    var body: some View {
        HStack(spacing: size * 0.12) {
            ForEach(Array(code.enumerated()), id: \.offset) { _, ch in
                Text(String(ch))
                    .font(Theme.display(size * 0.56))
                    .foregroundColor(Theme.yellow)
                    .frame(width: size, height: size * 0.88)
                    .background(RoundedRectangle(cornerRadius: size * 0.15).fill(Theme.ink))
                    .overlay(RoundedRectangle(cornerRadius: size * 0.15).strokeBorder(Theme.yellow.opacity(0.42), lineWidth: 2))
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Room code \(code.map(String.init).joined(separator: " "))")
    }
}

/// A button look that works with the Siri Remote: it grows and brightens when focused.
struct TVButtonStyle: ButtonStyle {
    var fill: Color = Theme.surface2
    var text: Color = Theme.text
    var focusedFill: Color = Theme.yellow
    var focusedText: Color = Theme.ink
    var corner: CGFloat = 18

    func makeBody(configuration: Configuration) -> some View {
        Inner(configuration: configuration, style: self)
    }

    private struct Inner: View {
        let configuration: ButtonStyle.Configuration
        let style: TVButtonStyle
        @Environment(\.isFocused) private var focused
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        var body: some View {
            configuration.label
                .foregroundColor(focused ? style.focusedText : style.text)
                .background(
                    RoundedRectangle(cornerRadius: style.corner).fill(focused ? style.focusedFill : style.fill)
                        .shadow(color: .black.opacity(focused ? 0.45 : 0), radius: 16, y: 10)
                )
                .overlay(RoundedRectangle(cornerRadius: style.corner)
                    .strokeBorder(focused ? Theme.text : Theme.line, lineWidth: focused ? 3 : 1)
                    .allowsHitTesting(false))
                .scaleEffect(reduceMotion ? 1 : (configuration.isPressed ? 0.97 : (focused ? 1.04 : 1)))
                .animation(reduceMotion ? nil : .easeOut(duration: 0.15), value: focused)
        }
    }
}

enum QRCode {
    static func image(for text: String) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 12, y: 12)),
              let cg = CIContext().createCGImage(output, from: output.extent) else { return nil }
        return UIImage(cgImage: cg)
    }
}
