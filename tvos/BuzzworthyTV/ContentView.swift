import SwiftUI

struct ContentView: View {
    @EnvironmentObject var host: GameHost

    var body: some View {
        ZStack {
            StageBackground()

            if let s = host.state {
                GameScreen(s: s)
            } else {
                VStack(spacing: 30) {
                    Wordmark(size: 96)
                    if let problem = host.problem {
                        Text(problem).font(Theme.body(34, .semibold)).foregroundColor(Theme.bad)
                    } else {
                        ProgressView().scaleEffect(1.5)
                        Text("Setting up the game...").font(Theme.body(30)).foregroundColor(Theme.muted)
                    }
                }
            }

            if host.state != nil && !host.online {
                VStack {
                    Text("Reconnecting to the internet...")
                        .font(Theme.body(24, .semibold))
                        .foregroundColor(Theme.ink)
                        .padding(.horizontal, 28).padding(.vertical, 10)
                        .background(Capsule().fill(Theme.yellow))
                    Spacer()
                }
            }
        }
        .overlay { if let s = host.state { ReactionLayer(s: s) } }
        .foregroundColor(Theme.text)
        .onPlayPauseCommand { host.act("advance") }
    }
}

/// BUZZ in yellow, WORTHY in white.
struct Wordmark: View {
    var size: CGFloat = 30
    var stacked = false

    var body: some View {
        if stacked {
            VStack(alignment: .leading, spacing: -size * 0.18) {
                Text("BUZZ").foregroundColor(Theme.yellow)
                Text("WORTHY").foregroundColor(Theme.text)
            }
            .font(Theme.display(size))
        } else {
            HStack(spacing: 0) {
                Text("BUZZ").foregroundColor(Theme.yellow)
                Text("WORTHY").foregroundColor(Theme.text)
            }
            .font(Theme.display(size))
        }
    }
}

struct GameScreen: View {
    @EnvironmentObject var host: GameHost
    let s: TVState

    private var showScores: Bool { !["lobby", "round-end", "gameover"].contains(s.phase) }

    var body: some View {
        VStack(spacing: 16) {
            if s.phase != "lobby" { Header(s: s) }
            Group {
                switch s.phase {
                case "lobby": LobbyView(s: s)
                case "board": BoardView(s: s)
                case "reading", "open", "answering", "reveal", "dd-answer": ClueView(s: s)
                case "dd-wager": DDWagerView(s: s)
                case "round-end": RoundEndView(s: s)
                case "final-wager": FinalWagerView(s: s)
                case "final-answer": FinalAnswerView(s: s)
                case "final-reveal": FinalRevealView(s: s)
                case "gameover": GameOverView(s: s)
                default: Spacer()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            ControlBar(s: s)
            if showScores { ScoreBar(s: s) }
        }
    }
}

struct Header: View {
    let s: TVState

    private var roundLabel: String? {
        switch s.round {
        case 1: return "Round 1"
        case 2: return "Round 2 \u{00B7} Double Up"
        case 3: return "Final Showdown"
        default: return nil
        }
    }

    var body: some View {
        HStack(spacing: 24) {
            HStack(spacing: 12) {
                Capsule().fill(Theme.yellow).frame(width: 5, height: 32).accessibilityHidden(true)
                Wordmark(size: 30)
            }
            if let label = roundLabel {
                Eyebrow(text: label, color: Theme.text, size: 18)
                    .padding(.horizontal, 18).padding(.vertical, 8)
                    .background(Capsule().fill(Theme.surface2))
            }
            Spacer()
            Text("Join at \(Config.joinSite)/play")
                .font(Theme.body(24)).foregroundColor(Theme.muted)
            Text(s.code)
                .font(Theme.display(26))
                .kerning(4)
                .foregroundColor(Theme.ink)
                .padding(.horizontal, 18).padding(.vertical, 6)
                .background(RoundedRectangle(cornerRadius: 12).fill(Theme.yellow))
                .accessibilityLabel("Room code \(s.code.map(String.init).joined(separator: " "))")
        }
        .padding(.bottom, 12)
        .overlay(alignment: .bottom) { Rectangle().fill(Theme.line).frame(height: 1).accessibilityHidden(true) }
    }
}

// MARK: - Scores along the bottom

struct ScoreBar: View {
    let s: TVState

    var body: some View {
        HStack(spacing: 14) {
            ForEach(s.players) { p in
                ScoreChip(p: p,
                          compact: s.players.count > 5,
                          picking: s.phase == "board" && p.id == s.controllerId,
                          buzzed: s.phase == "answering" && s.clue?.buzzedId == p.id,
                          hot: (p.streak ?? 0) >= (s.hotStreak ?? 3))
            }
        }
        .padding(.top, 12)
    }
}

struct ScoreChip: View {
    let p: Player
    let compact: Bool
    let picking: Bool
    let buzzed: Bool
    var hot = false

    var body: some View {
        let c = Color(hex: p.color)
        let key = buzzed ? Theme.mint : picking ? Theme.yellow : Theme.line
        HStack(spacing: 14) {
            Avatar(name: p.name, color: c, size: compact ? 44 : 54)
            VStack(alignment: .leading, spacing: 0) {
                Text(p.name).font(Theme.body(compact ? 20 : 22, .semibold)).foregroundColor(Theme.muted).lineLimit(1)
                Text(money(p.score))
                    .font(Theme.display(compact ? 24 : 30))
                    .foregroundColor(p.score < 0 ? Theme.bad : Theme.text)
                    .lineLimit(1)
                    .minimumScaleFactor(0.65)
            }
        }
        .padding(.leading, 14).padding(.trailing, compact ? 20 : 28).padding(.vertical, 12)
        .background(RoundedRectangle(cornerRadius: 18).fill(buzzed ? Theme.mint.opacity(0.17) : Theme.surface))
        .overlay(RoundedRectangle(cornerRadius: 18).strokeBorder(key, lineWidth: picking || buzzed ? 2.5 : 1))
        .overlay(alignment: .top) {
            if picking {
                Eyebrow(text: "Picking", color: Theme.ink, size: 13)
                    .padding(.horizontal, 12).padding(.vertical, 4)
                    .background(Capsule().fill(Theme.yellow))
                    .offset(y: -13)
            }
        }
        .overlay(alignment: .topTrailing) {
            if hot {
                Text("\u{1F525}\(p.streak ?? 0)")
                    .font(Theme.body(22, .heavy))
                    .padding(.horizontal, 10).padding(.vertical, 2)
                    .background(Capsule().fill(Theme.surface2))
                    .offset(x: 10, y: -16)
            }
        }
        .opacity(p.connected ? 1 : 0.4)
        .scaleEffect(buzzed ? 1.1 : 1)
        .offset(y: buzzed ? -10 : 0)
        .animation(.spring(response: 0.3), value: buzzed)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(p.name), \(money(p.score))")
        .accessibilityValue(buzzed ? "Answering" : picking ? "Picking" : p.connected ? "Connected" : "Disconnected")
    }
}

// MARK: - Buttons for the TV's own controls

struct ControlBar: View {
    @EnvironmentObject var host: GameHost
    let s: TVState

    struct Item: Identifiable {
        let id: String
        let title: String
        let body: [String: Any]
    }

    private var buttons: [Item] {
        var b: [Item] = []
        let ph = s.phase
        if ph == "lobby" && !s.players.isEmpty { b.append(Item(id: "start", title: "Start game", body: ["type": "start"])) }
        if s.hostMode && ph == "reading" { b.append(Item(id: "open", title: "Open buzzers", body: ["type": "openNow"])) }
        if s.hostMode && (ph == "answering" || ph == "dd-answer") {
            b.append(Item(id: "right", title: "Correct", body: ["type": "judge", "correct": true]))
            b.append(Item(id: "wrong", title: "Wrong", body: ["type": "judge", "correct": false]))
        }
        if ["reading", "open", "answering", "dd-wager", "dd-answer"].contains(ph) { b.append(Item(id: "skip", title: "Skip clue", body: ["type": "skip"])) }
        if s.lastResult != nil && ["reveal", "open", "board"].contains(ph) { b.append(Item(id: "flip", title: "Flip last ruling", body: ["type": "override"])) }
        if ["reveal", "round-end", "final-wager", "final-answer", "final-reveal"].contains(ph) { b.append(Item(id: "next", title: "Continue", body: ["type": "advance"])) }
        if ph == "board" { b.append(Item(id: "end", title: "End round early", body: ["type": "endRound"])) }
        if ph == "gameover" { b.append(Item(id: "again", title: "Play again", body: ["type": "playAgain"])) }
        return b
    }

    var body: some View {
        HStack(spacing: 18) {
            ForEach(buttons) { item in
                let primary = ["start", "again"].contains(item.id)
                Button { host.act(item.body) } label: { label(item.title, big: primary) }
                    .buttonStyle(TVButtonStyle(fill: primary ? Theme.yellow : Theme.surface2,
                                               text: primary ? Theme.ink : Theme.text))
            }
            if s.phase == "lobby" {
                Button { host.newRoom() } label: { label("New room code", big: false) }
                    .buttonStyle(TVButtonStyle())
            }
            if s.phase == "lobby" || s.phase == "gameover" {
                Button { host.toggleMusic() } label: {
                    HStack(spacing: 10) {
                        Image(systemName: host.musicOn ? "music.note" : "speaker.slash.fill")
                        Text(host.musicOn ? "Music on" : "Music off")
                    }
                    .font(Theme.body(22, .semibold))
                    .padding(.horizontal, 24).padding(.vertical, 11)
                }
                .buttonStyle(TVButtonStyle())
            }
            Spacer()
            if ["reveal", "round-end", "final-wager", "final-answer", "final-reveal"].contains(s.phase) {
                HStack(spacing: 8) {
                    Image(systemName: "playpause.fill")
                    Text("on the remote also continues")
                }
                .font(Theme.body(20)).foregroundColor(Theme.muted)
            }
        }
        .frame(minHeight: 64)
    }

    private func label(_ text: String, big: Bool) -> some View {
        Text(text)
            .font(Theme.body(big ? 28 : 22, big ? .heavy : .semibold))
            .padding(.horizontal, big ? 34 : 24).padding(.vertical, big ? 14 : 11)
    }
}

// MARK: - Emoji reactions from phones

/// Emoji that players tap on their phones float up the screen with their name.
struct ReactionLayer: View {
    let s: TVState
    @State private var seen = 0
    @State private var items: [Floater] = []

    struct Floater: Identifiable {
        let id: Int
        let emoji: String
        let name: String
        let color: Color
        let x: CGFloat
    }

    var body: some View {
        GeometryReader { geo in
            ZStack {
                ForEach(items) { f in
                    FloatingEmoji(f: f)
                        .position(x: geo.size.width * f.x, y: geo.size.height - 170)
                }
            }
        }
        .allowsHitTesting(false)
        .onAppear { take(s.reactions ?? []) }
        .onChange(of: s.reactions ?? []) { _, list in take(list) }
    }

    private func take(_ list: [Reaction]) {
        for r in list where r.id > seen {
            seen = r.id
            let p = s.player(r.pid)
            let f = Floater(id: r.id, emoji: r.e, name: p?.name ?? "", color: Color(hex: p?.color ?? "#ffffff"), x: CGFloat.random(in: 0.08...0.92))
            items.append(f)
            DispatchQueue.main.asyncAfter(deadline: .now() + 3.6) { items.removeAll { $0.id == f.id } }
        }
    }
}

struct FloatingEmoji: View {
    let f: ReactionLayer.Floater
    @State private var up = false

    var body: some View {
        VStack(spacing: 4) {
            Text(f.emoji).font(.system(size: 90))
            if !f.name.isEmpty {
                Text(f.name)
                    .font(Theme.body(20, .heavy))
                    .foregroundColor(Theme.ink)
                    .padding(.horizontal, 12).padding(.vertical, 3)
                    .background(Capsule().fill(f.color))
            }
        }
        .scaleEffect(up ? 1 : 0.4)
        .offset(y: up ? -560 : 0)
        .opacity(up ? 0 : 1)
        .onAppear {
            withAnimation(.easeOut(duration: 3.4)) { up = true }
        }
    }
}
