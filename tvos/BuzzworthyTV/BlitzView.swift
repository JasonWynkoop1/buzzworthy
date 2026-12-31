import SwiftUI

private let gold = Color(hex: "#FFDA69")
private let plum = Color(hex: "#22133F")
private let hues = [Color(hex: "#FF84B6"), Color(hex: "#86DFFF"), gold, Theme.mint]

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
            NightSky(celebrating: match.phase == .finish || match.phase == .count, quiet: match.phase == .ask || match.phase == .reveal)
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
                VStack(spacing: 6) {
                    Text("12 questions  •  Double points on the last three")
                    if !match.local {
                        Text("★ Double one answer per game on your phone").font(Theme.body(27,.semibold)).foregroundColor(gold)
                    }
                }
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
                    if match.phase == .reveal && p.starRound == match.round {
                        Image(systemName: "star.fill").foregroundColor(hit ? Theme.ink : gold)
                    }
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
                GeometryReader { geo in
                    ZStack(alignment:.leading) {
                        Capsule().fill(.white.opacity(0.18))
                        Capsule().fill(match.seconds <= 5 ? gold : Theme.mint)
                            .frame(width:geo.size.width * CGFloat(match.seconds) / CGFloat(match.duration))
                            .animation(reduced ? nil : .linear(duration:0.9),value:match.seconds)
                    }
                }.frame(height: 12)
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
            if !asking && !match.local {
                let votes = match.entries.filter { $0.pick == i }.count
                Label(String(votes), systemImage: "person.fill").font(Theme.body(27,.bold))
                    .accessibilityLabel("\(votes) votes")
            }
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
                MirrorBall().frame(width: 300,height: 300)
                    .offset(x: -620,y: CGFloat(5-match.seconds)*68)
                    .animation(.linear(duration: 0.95), value: match.seconds)
            }
        }
    }

    private var results: some View {
        VStack(spacing: 30) {
            Text("✦   HAPPY 2027   ✦").font(Theme.title(40)).foregroundColor(Theme.mint)
            Text(match.winners).font(Theme.display(85)).lineLimit(1).minimumScaleFactor(0.4).foregroundColor(gold)
                .shadow(color: .black, radius: 8, y: 6)
            HStack(alignment:.bottom, spacing: 18) {
                if match.entries.count > 1 { podiumPlace(1) }
                podiumPlace(0)
                if match.entries.count > 2 { podiumPlace(2) }
            }.frame(height: 380, alignment: .bottom)
            roster
            HStack(spacing: 30) {
                action("Play again") { match.start() }
                action("Change players") { match.reset() }
                action("Choose game", exit)
            }
        }.frame(width: 1550).padding(.bottom, 70)
    }

    private func podiumPlace(_ index: Int) -> some View {
        let entry = match.ranked[index]
        let place = match.ranked.filter { $0.score > entry.score }.count + 1
        let color = [gold, Color(hex:"#A5E5FF"), Color(hex:"#FFAE93")][place-1]
        return VStack(spacing: 12) {
            if place == 1 { Image(systemName:"crown.fill").font(.system(size:48)).foregroundColor(gold) }
            Text(entry.name).font(Theme.title(38)).lineLimit(1).minimumScaleFactor(0.57)
            Text("\(entry.score) pts").font(Theme.body(36,.heavy)).foregroundColor(color)
            Text("#\(place)").font(Theme.display(64)).foregroundColor(color)
                .frame(maxWidth:.infinity).frame(height:CGFloat(240-place*48))
                .background(LinearGradient(colors:[color.opacity(0.42),plum],startPoint:.top,endPoint:.bottom))
                .overlay(Rectangle().stroke(color,lineWidth:3))
        }.frame(width:400).shadow(color:plum,radius:7,y:5)
    }
}
