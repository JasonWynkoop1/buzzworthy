import SwiftUI

private let gold = Color(hex: "#FFDA69")
private let plum = Color(hex: "#22133F")
private let hues = [Color(hex: "#FF84B6"), Color(hex: "#86DFFF"), gold, Theme.mint]

private struct NightSky: View {
    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(hex: "#0B0926"), plum, Color(hex: "#451C68"), Color(hex: "#AD467D")],
                           startPoint: .top, endPoint: .bottom)
            Canvas { context, size in
                for i in 0..<160 {
                    let x = CGFloat((i * 137) % 191) / 191 * size.width
                    let y = CGFloat((i * i * 41) % 187) / 187 * size.height
                    context.fill(Path(ellipseIn: CGRect(x: x, y: y, width: 3, height: 3)), with: .color(.white.opacity(0.45)))
                }
                for (i, center) in [CGPoint(x: 100,y: 210),CGPoint(x: size.width-80,y: 340),CGPoint(x: size.width/2,y: 45)].enumerated() {
                    for j in 0..<52 {
                        let a = CGFloat(j) * .pi / 26
                        let length = CGFloat(100 + (j * 37) % 145)
                        var line = Path()
                        line.move(to: CGPoint(x: center.x + cos(a)*48, y: center.y + sin(a)*48))
                        line.addLine(to: CGPoint(x: center.x + cos(a)*length, y: center.y + sin(a)*length))
                        context.stroke(line, with: .color(hues[i].opacity(0.48)), style: StrokeStyle(lineWidth: 2, dash: [50,9,4,6,2,8]))
                    }
                }
                for i in 0..<48 {
                    let width = size.width/48
                    let height = CGFloat(32 + (i * 71) % 96)
                    let x = CGFloat(i)*width, y = size.height-height
                    context.fill(Path(CGRect(x: x, y: y, width: width+1, height: height)), with: .color(Theme.ink))
                    for j in 0..<Int(height/14) {
                        let rect = CGRect(x: x + 7 + CGFloat((j+i)%3)*10, y: y+7+CGFloat(j)*14, width: 4, height: 6)
                        context.fill(Path(rect), with: .color(gold.opacity(0.7)))
                    }
                }
            }
        }.ignoresSafeArea().accessibilityHidden(true)
    }
}

private struct MirrorBall: View {
    var body: some View {
        Canvas { context, size in
            let w = size.width/10
            let colors = [Theme.mint, Color.white, Color.cyan, Color.indigo, Color.pink, gold]
            for i in 0..<100 {
                let r = CGRect(x: CGFloat(i%10)*w, y: CGFloat(i/10)*w, width: w-1, height: w-1)
                context.fill(Path(r), with: .color(colors[(i*i/3 + i*7)%6]))
            }
        }
        .clipShape(Circle()).overlay(Circle().stroke(.white, lineWidth: 3))
        .shadow(color: Theme.mint, radius: 22)
        .overlay(alignment: .topLeading) { Image(systemName: "sparkle").font(.system(size: 48)).foregroundColor(.white) }
    }
}

private struct BlitzLogo: View {
    var body: some View {
        VStack(spacing: -15) {
            HStack(spacing: 1) {
                Text("BALL DR")
                MirrorBall().frame(width: 80, height: 80)
                Text("P")
            }.font(Theme.display(92))
            Text("BLITZ").font(Theme.display(134)).foregroundColor(gold)
        }.rotationEffect(.degrees(-4)).shadow(color: .pink.opacity(0.65), radius: 0, y: 7)
        .accessibilityElement(children: .ignore).accessibilityLabel("Ball Drop Blitz")
    }
}

private func action(_ title: String, active: Bool = false, _ perform: @escaping () -> Void) -> some View {
    Button(action: perform) {
        Text(title).font(Theme.body(30,.bold)).padding(.horizontal, 32).frame(height: 76)
    }.buttonStyle(TVButtonStyle(fill: active ? Theme.mint : plum, text: active ? Theme.ink : .white, focusedFill: gold))
}

struct GameNightView: View {
    @EnvironmentObject var host: GameHost
    enum Game { case picker, classic, blitz }
    @State private var screen: Game = ProcessInfo.processInfo.arguments.contains("-classic") ? .classic : .picker

    var body: some View {
        switch screen {
        case .picker:
            ZStack {
                NightSky()
                VStack(spacing: 70) {
                    Text("Family Game Night").font(Theme.display(70))
                    HStack(spacing: 50) {
                        VStack(spacing: 38) {
                            BlitzLogo().frame(height: 270)
                            Text("2026 trivia  •  Everyone answers together")
                            action("Play Ball Drop Blitz") { screen = .blitz }
                        }.frame(width: 820, height: 580).background(plum.opacity(0.9), in: RoundedRectangle(cornerRadius: 44))
                        VStack(spacing: 38) {
                            Wordmark(size: 92, stacked: true).frame(height: 270)
                            Text("Classic boards  •  Buzz in first")
                            action("Play Buzzworthy") { screen = .classic }
                        }.frame(width: 760, height: 580).background(Theme.ink.opacity(0.85), in: RoundedRectangle(cornerRadius: 44))
                    }.font(Theme.body(30))
                }.padding(.bottom, 65)
            }.foregroundColor(Theme.text)
            #if DEBUG
            .onAppear {
                if ProcessInfo.processInfo.arguments.contains("-blitz-check") {
                    DispatchQueue.main.asyncAfter(deadline: .now()+4) { screen = .blitz }
                }
            }
            #endif
        case .classic:
            ContentView()
                .onAppear { host.start(); host.sound.wantTheme(true) }
                .onExitCommand {
                    if host.state?.phase == "lobby" || host.state?.phase == "gameover" || host.problem != nil {
                        host.sound.wantTheme(false)
                        screen = .picker
                    }
                }
        case .blitz:
            BlitzView { screen = .picker }
        }
    }
}

struct BlitzView: View {
    @StateObject private var match = BlitzHost()
    @Environment(\.scenePhase) private var scene
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var leaving = false
    @State private var changing = false
    let exit: () -> Void

    var body: some View {
        ZStack {
            NightSky()
            if let problem = match.problem {
                Text(problem)
            } else {
                switch match.phase {
                case .lobby: lobby
                case .ask, .reveal: question
                case .count: countdown
                case .finish: results
                }
            }
        }
        .foregroundColor(Theme.text).font(Theme.body(32)).multilineTextAlignment(.center)
        .onAppear { match.open() }
        .onDisappear { match.close() }
        .onChange(of: scene) { _, value in if value == .active { match.resume() } }
        .onPlayPauseCommand { if !leaving && !changing { match.advance() } }
        .onExitCommand {
            if match.phase == .lobby || match.phase == .finish { exit() }
            else { leaving = true }
        }
        .alert("End this match?", isPresented: $leaving) {
            Button("Keep playing", role: .cancel) {}
            Button("Return to lobby", role: .destructive) { match.reset() }
        }
        .alert("Switch controls and clear the roster?", isPresented: $changing) {
            Button("Cancel", role: .cancel) {}
            Button("Switch") { match.setLocal(!match.local) }
        }
    }

    private var lobby: some View {
        HStack(spacing: 65) {
            VStack(spacing: 30) {
                Text("✦   NEW YEAR’S EVE  2026   ✦").font(Theme.title(27)).foregroundColor(Theme.mint)
                BlitzLogo().padding(.vertical, 18)
                Text("12 questions  •  Double points on the last three")
                HStack(spacing: 24) {
                    action(match.teams ? "Teams  ✓" : "Individuals  ✓", active: true) { match.toggleTeams() }
                    action("\(match.duration) seconds") { match.duration = match.duration == 20 ? 40 : 20 }
                    action(match.local ? "Use phones" : "TV only") {
                        if match.entries.isEmpty { match.setLocal(!match.local) } else { changing = true }
                    }
                }
                if match.entries.isEmpty {
                    Text("Waiting for \(match.teams ? "teams" : "players")…").foregroundColor(Theme.mint)
                } else {
                    roster
                    action("Start game  ·  ▶︎Ⅱ", active: true) { match.start() }
                }
            }.frame(width: 1030)
            VStack(spacing: 24) {
                if match.local {
                    Image(systemName: "pencil.and.list.clipboard").font(.system(size: 86)).foregroundColor(gold)
                    Text("Pencil & paper").font(Theme.title(43))
                    Text("Write down A, B, C or D. After the reveal, select each correct \(match.teams ? "team" : "player") to score.")
                    if match.entries.count < 12 {
                        action(match.teams ? "Add team" : "Add player") { match.addSeat() }
                    }
                } else {
                    Text(match.online ? "Scan to join" : "Connecting…").font(Theme.title(42))
                    Text(match.teams ? "One phone per team" : "One phone per player")
                    if let img = QRCode.image(for: "https://\(Config.joinSite)/blitz?join=\(match.room)") {
                        Image(uiImage: img).interpolation(.none).resizable().frame(width: 320, height: 320)
                            .padding(22).background(.white, in: RoundedRectangle(cornerRadius: 24))
                    }
                    Text("\(Config.joinSite)/blitz?join").font(Theme.body(27, .semibold))
                    Text(match.room).font(Theme.display(64)).tracking(7).foregroundColor(gold)
                }
                Text("Select a name to remove it.").font(Theme.body(25)).foregroundColor(Theme.muted)
                action("Choose another game", exit)
            }.padding(36).frame(width: 590).background(plum.opacity(0.96), in: RoundedRectangle(cornerRadius: 42))
        }.padding(.bottom, 40)
    }

    private var roster: some View {
        let lobby = match.phase == .lobby
        let scoring = match.phase == .reveal && match.local
        let list = lobby || scoring ? match.entries : match.ranked
        return LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 16), count: lobby ? 4 : 6), spacing: 15) {
            ForEach(list) { p in
                let hit = match.phase == .reveal && p.pick == match.correct
                let label = HStack(spacing: 8) {
                    if hit { Image(systemName: "checkmark.circle.fill") }
                    Text(p.name).lineLimit(1).minimumScaleFactor(0.62)
                    if !lobby { Text("\(p.score)").bold() }
                }.font(Theme.body(27, .semibold)).padding(.horizontal, 10).frame(maxWidth: .infinity).frame(height: 57)
                if lobby || scoring {
                    Button {
                        if lobby { match.remove(p.id) } else { match.award(p.id) }
                    } label: { label }
                    .buttonStyle(TVButtonStyle(fill: hit ? Theme.mint : plum, text: hit ? Theme.ink : .white))
                } else {
                    label.foregroundColor(hit ? Theme.ink : .white)
                        .background(hit ? Theme.mint : plum, in: RoundedRectangle(cornerRadius: 14))
                }
            }
        }
    }

    private var question: some View {
        let asking = match.phase == .ask
        return VStack(spacing: 25) {
            HStack {
                Text("Ball Drop Blitz").font(Theme.title(35)).foregroundColor(gold)
                Spacer()
                Text("Question \(match.round + 1) of 12")
                Spacer()
                Text("\(match.points) points").font(Theme.title(34)).foregroundColor(match.points == 200 ? gold : Theme.mint)
            }
            if let card = match.card {
                Text(card.category).font(Theme.title(32)).foregroundColor(Theme.mint)
                Text(card.q).font(Theme.body(59, .heavy)).lineLimit(3).minimumScaleFactor(0.73).frame(height: 195)
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 18) {
                    ForEach(match.choices.indices, id: \.self) { i in
                        option(i, asking: asking)
                    }
                }
            }
            if asking {
                ProgressView(value: Double(match.seconds), total: Double(match.duration)).tint(Theme.mint)
                HStack(spacing: 40) {
                    Text("\(match.seconds)s").font(Theme.display(50)).foregroundColor(match.seconds <= 5 ? gold : .white)
                    Text(match.local ? "Write down your answer" : match.online ? "\(match.locked) of \(match.entries.count) locked in" : "Reconnecting…")
                    action("Reveal answer") { match.reveal() }
                }
            } else {
                roster
                HStack(spacing: 35) {
                    if match.local { Text("Select correct entries to score. Select again to undo.").font(Theme.body(28)) }
                    action(match.round == 11 ? "Start the ball drop" : match.round == 8 ? "Start double points" : "Next question", active: true) { match.advance() }
                }
            }
        }.frame(width: 1610).padding(.bottom, 36)
    }

    private func option(_ i: Int, asking: Bool) -> some View {
        let hit = !asking && i == match.correct
        return HStack(spacing: 25) {
            Text(["A","B","C","D"][i]).font(Theme.display(40)).foregroundColor(Theme.ink)
                .frame(width: 74,height: 74).background(hues[i], in: RoundedRectangle(cornerRadius: 16))
            Text(match.choices[i]).font(Theme.body(42, .heavy)).lineLimit(2).minimumScaleFactor(0.75)
            Spacer()
            if hit { Image(systemName: "checkmark.circle.fill") }
        }.padding(.horizontal, 24).frame(height: 123)
        .foregroundColor(hit ? Theme.ink : .white)
        .background(hit ? Theme.mint : plum, in: RoundedRectangle(cornerRadius: 24))
        .overlay(RoundedRectangle(cornerRadius: 24).stroke(hues[i],lineWidth: 3))
        .opacity(asking || hit ? 1 : 0.58)
    }

    private var countdown: some View {
        ZStack {
            VStack(spacing: 25) {
                Text("THE BALL DROP").font(Theme.title(48))
                Text("\(match.seconds)").font(Theme.display(300)).foregroundColor(gold)
                Text("Here comes 2027!").font(Theme.title(50))
            }
            if !reduced {
                Rectangle().fill(gold).frame(width: 6,height: 780).offset(x: -620)
                MirrorBall().frame(width: 190,height: 190)
                    .offset(x: -620,y: CGFloat(5-match.seconds)*72)
                    .animation(.linear(duration: 0.95), value: match.seconds)
            }
        }
    }

    private var results: some View {
        VStack(spacing: 40) {
            MirrorBall().frame(width: 140,height: 140)
            Text("Happy 2027!").font(Theme.title(57))
            Text(match.winners).font(Theme.display(92)).lineLimit(1).minimumScaleFactor(0.4).foregroundColor(gold)
            Text("First place  •  \(match.ranked.first?.score ?? 0) points").font(Theme.body(42,.heavy))
            roster
            HStack(spacing: 30) {
                action("Play again") { match.start() }
                action("Change players") { match.reset() }
                action("Choose game", exit)
            }
        }.frame(width: 1600).padding(.bottom, 46)
    }
}
