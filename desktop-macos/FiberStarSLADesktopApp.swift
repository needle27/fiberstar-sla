import SwiftUI
import AppKit
import Combine

// MARK: - Resizable Key-Capable Floating Panel

final class SLAPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
}

final class WindowControllerState: ObservableObject {
    @Published var isPinned: Bool = true
    var onTogglePin: ((Bool) -> Void)?
    var onHidePanel: (() -> Void)?

    func togglePin() {
        isPinned.toggle()
        onTogglePin?(isPinned)
    }

    func hidePanel() {
        onHidePanel?()
    }
}

// MARK: - AppDelegate (Floating Panel + Menu Bar Status Item + Global Cmd+V Monitor)

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var panel: SLAPanel?
    private var statusItem: NSStatusItem?
    private var statusTimer: Timer?
    private var keyMonitor: Any?

    private let store = IncidentStore()
    private let windowState = WindowControllerState()

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)

        setupPanel()
        setupStatusBar()
        setupKeyMonitor()
    }

    func applicationWillTerminate(_ notification: Notification) {
        statusTimer?.invalidate()
        if let monitor = keyMonitor {
            NSEvent.removeMonitor(monitor)
        }
    }

    private func setupPanel() {
            let rootView = CountdownWidgetView(store: store, windowState: windowState)
            let hosting = NSHostingView(rootView: rootView)
            hosting.sizingOptions = [] // Cegah NSHostingView memaksa NSPanel membesar melebihi layar

            let visibleFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
            let maxAllowedHeight = max(420, visibleFrame.height - 32)
            let maxAllowedWidth = max(380, visibleFrame.width - 32)

            let defaultWidth: CGFloat = min(430, maxAllowedWidth)
            let defaultHeight: CGFloat = min(640, maxAllowedHeight)

            let panel = SLAPanel(
                contentRect: NSRect(x: 0, y: 0, width: defaultWidth, height: defaultHeight),
                styleMask: [.borderless, .resizable, .nonactivatingPanel],
                backing: .buffered,
                defer: false
            )
            panel.contentView = hosting
            panel.appearance = NSAppearance(named: .darkAqua)
            panel.isOpaque = false
            panel.backgroundColor = .clear
            panel.hasShadow = true
            panel.minSize = NSSize(width: 360, height: 360)
            panel.maxSize = NSSize(width: min(960, maxAllowedWidth), height: maxAllowedHeight)
            panel.level = .floating
            panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
            panel.isMovableByWindowBackground = true
            panel.hidesOnDeactivate = false

            let autosaveName = "FiberStarSLAPanelFrameV3"
            if !panel.setFrameUsingName(autosaveName) {
                panel.center()
            }

            // Pastikan frame yang tersimpan tidak pernah melebihi tinggi/lebar layar saat ini
            var frame = panel.frame
            if frame.height > maxAllowedHeight {
                frame.size.height = maxAllowedHeight
                frame.origin.y = visibleFrame.minY + (visibleFrame.height - maxAllowedHeight) / 2
            }
            if frame.width > maxAllowedWidth {
                frame.size.width = maxAllowedWidth
            }
            if !visibleFrame.intersects(frame) {
                frame.origin.x = visibleFrame.midX - frame.width / 2
                frame.origin.y = visibleFrame.midY - frame.height / 2
            }
            panel.setFrame(frame, display: true)
            panel.setFrameAutosaveName(autosaveName)
            panel.orderFrontRegardless()

            windowState.onTogglePin = { [weak panel] pinned in
                panel?.level = pinned ? .floating : .normal
            }
            windowState.onHidePanel = { [weak panel] in
                panel?.orderOut(nil)
            }

            self.panel = panel
        }

    private func setupStatusBar() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        item.button?.font = NSFont.monospacedDigitSystemFont(ofSize: 12, weight: .semibold)
        item.button?.title = "SLA"

        let menu = NSMenu()
        menu.addItem(withTitle: "Tampilkan / Fokus Panel", action: #selector(showOrTogglePanel), keyEquivalent: "")
        menu.addItem(withTitle: "Paste Tiket dari Clipboard", action: #selector(pasteFromStatusMenu), keyEquivalent: "")
        let pinItem = NSMenuItem(title: "Selalu di Atas (Pin)", action: #selector(togglePinFromMenu), keyEquivalent: "")
        pinItem.state = .on
        pinItem.tag = 101
        menu.addItem(pinItem)
        menu.addItem(.separator())
        menu.addItem(withTitle: "Quit FiberStar SLA", action: #selector(quitApp), keyEquivalent: "q")
        menu.items.forEach { $0.target = self }
        item.menu = menu

        self.statusItem = item
        updateStatusBarTitle()

        statusTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in
            self?.updateStatusBarTitle()
        }
    }

    private func setupKeyMonitor() {
        keyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard let self = self,
                  let panel = self.panel,
                  event.window === panel,
                  panel.attachedSheet == nil else {
                return event
            }

            let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
            let key = event.charactersIgnoringModifiers?.lowercased()

            // Shift+Cmd+V always pastes ticket from clipboard; plain Cmd+V pastes when not typing in a text field
            if key == "v" && flags == [.command, .shift] {
                self.store.pasteFromClipboard()
                return nil
            }
            if key == "v" && flags == .command && !(panel.firstResponder is NSTextView) {
                self.store.pasteFromClipboard()
                return nil
            }

            return event
        }
    }

    private func updateStatusBarTitle() {
        guard let button = statusItem?.button else { return }
        let now = Date()
        let activeCount = store.count(for: .active, at: now)
        let overdueCount = store.count(for: .overdue, at: now)

        if let pinItem = statusItem?.menu?.item(withTag: 101) {
            pinItem.state = windowState.isPinned ? .on : .off
        }

        if overdueCount > 0 {
            button.title = "SLA !\(overdueCount) (\(activeCount))"
        } else if let urgent = store.mostUrgentActive(at: now) {
            button.title = "SLA \(activeCount) • \(urgent.formattedCountdown(at: now))"
        } else {
            let total = store.incidents.count
            button.title = total > 0 ? "SLA \(total)" : "SLA"
        }
    }

    @objc private func showOrTogglePanel() {
        guard let panel = panel else { return }
        if panel.isVisible && panel.isKeyWindow {
            panel.orderOut(nil)
        } else {
            panel.orderFrontRegardless()
            panel.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
        }
    }

    @objc private func pasteFromStatusMenu() {
        store.pasteFromClipboard()
        panel?.orderFrontRegardless()
    }

    @objc private func togglePinFromMenu() {
        windowState.togglePin()
        updateStatusBarTitle()
    }

    @objc private func quitApp() {
        NSApp.terminate(nil)
    }
}

// MARK: - Main Widget View

struct CountdownWidgetView: View {
    @ObservedObject var store: IncidentStore
    @ObservedObject var windowState: WindowControllerState

    @State private var now = Date()
    @State private var showPasteDrawer = false
    @State private var pasteInput = ""
    @State private var selectedIncident: Incident? = nil
    @AppStorage("FiberStarSLACompactMode") private var isCompactMode = false

    private let timer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    var body: some View {
        let counts = store.counts(at: now)
        let visible = store.visibleIncidents(at: now)

        VStack(spacing: 10) {
            headerBar(activeCount: counts.active, overdueCount: counts.overdue)

            if let message = store.bannerMessage {
                bannerView(message: message, isError: store.bannerIsError)
            }

            if showPasteDrawer {
                pasteDrawer
            }

            filterAndSearchBar(counts: counts)

            Divider()
                .background(Color.white.opacity(0.10))

            taskList(visible: visible)

            footerBar(visibleCount: visible.count, totalCount: store.incidents.count)
        }
        .padding(14)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(
            LinearGradient(
                colors: [
                    Color(red: 0.09, green: 0.12, blue: 0.18),
                    Color(red: 0.04, green: 0.06, blue: 0.10)
                ],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
        )
        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .strokeBorder(Color.white.opacity(0.14), lineWidth: 1)
        )
        .preferredColorScheme(.dark)
        .onReceive(timer) { now = $0 }
        .onChange(of: store.lastMutationAt) { newDate in
            now = newDate
        }
        .sheet(item: $selectedIncident) { item in
            IncidentDetailSheet(
                incident: item,
                now: now,
                onSave: { updated in
                    store.updateIncident(updated)
                },
                onDelete: { id in
                    store.deleteIncident(id: id)
                }
            )
        }
    }

    // MARK: - Header

    private func headerBar(activeCount: Int, overdueCount: Int) -> some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text("FIBERSTAR SLA")
                        .font(.system(size: 11, weight: .bold, design: .rounded))
                        .tracking(1.1)
                        .foregroundColor(.white.opacity(0.92))

                    Text("6 JAM")
                        .font(.system(size: 9, weight: .bold, design: .rounded))
                        .foregroundColor(.cyan)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Color.cyan.opacity(0.16))
                        .clipShape(Capsule())
                }

                HStack(spacing: 6) {
                    Text("\(activeCount) aktif")
                        .font(.system(size: 10, weight: .medium))
                        .foregroundColor(.white.opacity(0.60))

                    if overdueCount > 0 {
                        Text("• \(overdueCount) OVER SLA")
                            .font(.system(size: 10, weight: .bold))
                            .foregroundColor(Color(red: 0.85, green: 0.50, blue: 1.0))
                    }
                }
            }

            Spacer(minLength: 4)

            Button {
                store.pasteFromClipboard()
                now = Date()
            } label: {
                HStack(spacing: 4) {
                    Image(systemName: "doc.on.clipboard")
                        .font(.system(size: 10, weight: .bold))
                    Text("Paste")
                        .font(.system(size: 10, weight: .bold))
                }
                .foregroundColor(.white)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(Color.blue.opacity(0.85))
                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            }
            .buttonStyle(.plain)
            .help("Paste 1 atau banyak tiket dari Clipboard langsung mulai countdown (⌘V)")

            HeaderIconButton(
                systemName: showPasteDrawer ? "xmark" : "plus",
                tint: showPasteDrawer ? .orange : .white.opacity(0.14),
                helpText: "Buka kotak Paste Manual / Bulk"
            ) {
                withAnimation(.easeInOut(duration: 0.16)) {
                    showPasteDrawer.toggle()
                }
            }

            HeaderIconButton(
                systemName: isCompactMode ? "rectangle.grid.1x2" : "list.bullet",
                tint: .white.opacity(0.14),
                helpText: isCompactMode ? "Ganti ke Tampilan Detail" : "Ganti ke Tampilan Ringkas (ideal untuk 100 tiket)"
            ) {
                isCompactMode.toggle()
            }

            HeaderIconButton(
                systemName: windowState.isPinned ? "pin.fill" : "pin.slash",
                tint: windowState.isPinned ? .cyan.opacity(0.32) : .white.opacity(0.14),
                helpText: windowState.isPinned ? "Selalu di Atas: AKTIF" : "Selalu di Atas: NONAKTIF"
            ) {
                windowState.togglePin()
            }

            HeaderIconButton(
                systemName: "minus",
                tint: .white.opacity(0.14),
                helpText: "Sembunyikan ke Menu Bar"
            ) {
                windowState.hidePanel()
            }

            HeaderIconButton(
                systemName: "power",
                tint: .red.opacity(0.32),
                helpText: "Tutup Aplikasi"
            ) {
                NSApp.terminate(nil)
            }
        }
    }

    // MARK: - Banner

    private func bannerView(message: String, isError: Bool) -> some View {
        HStack(spacing: 6) {
            Image(systemName: isError ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
                .font(.system(size: 11))
                .foregroundColor(isError ? .orange : .green)
            Text(message)
                .font(.system(size: 10, weight: .semibold))
                .foregroundColor(.white.opacity(0.92))
                .lineLimit(2)
            Spacer()
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 7)
        .background((isError ? Color.orange : Color.green).opacity(0.18))
        .overlay(
            RoundedRectangle(cornerRadius: 9, style: .continuous)
                .strokeBorder((isError ? Color.orange : Color.green).opacity(0.38), lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
    }

    // MARK: - Collapsible Bulk / Manual Paste Drawer

    private var pasteDrawer: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("PASTE TIKET / INCIDENT (BISA BANYAK SEKALIGUS)")
                    .font(.system(size: 9, weight: .bold))
                    .tracking(0.8)
                    .foregroundColor(.white.opacity(0.65))
                Spacer()
                Button("Muat 3 Contoh") {
                    store.loadSamples()
                    now = Date()
                    showPasteDrawer = false
                }
                .buttonStyle(.plain)
                .font(.system(size: 10, weight: .semibold))
                .foregroundColor(.cyan)
            }

            ZStack(alignment: .topLeading) {
                TextEditor(text: $pasteInput)
                    .scrollContentBackground(.hidden)
                    .font(.system(size: 11, design: .monospaced))
                    .foregroundColor(.white)
                    .frame(height: 105)
                    .padding(6)
                    .background(Color.black.opacity(0.35))
                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .strokeBorder(Color.white.opacity(0.14), lineWidth: 1)
                    )

                if pasteInput.isEmpty {
                    Text("Tempel teks [INCIDENT NOTIFICATION ...] atau [TSHOOT] di sini...")
                        .font(.system(size: 10))
                        .foregroundColor(.white.opacity(0.35))
                        .padding(.horizontal, 12)
                        .padding(.vertical, 10)
                        .allowsHitTesting(false)
                }
            }

            HStack(spacing: 8) {
                Button("Mulai Countdown") {
                    let res = store.ingest(rawText: pasteInput)
                    now = Date()
                    if res.added > 0 || res.updated > 0 {
                        pasteInput = ""
                        showPasteDrawer = false
                    }
                }
                .buttonStyle(WidgetButtonStyle(tint: .blue))
                .disabled(pasteInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

                Button("Isi dari Clipboard") {
                    if let clip = NSPasteboard.general.string(forType: .string) {
                        pasteInput = clip
                    }
                }
                .buttonStyle(WidgetButtonStyle(tint: .white.opacity(0.16)))

                Button("Bersihkan") {
                    pasteInput = ""
                }
                .buttonStyle(WidgetButtonStyle(tint: .white.opacity(0.10)))
            }
        }
        .padding(10)
        .background(Color.white.opacity(0.05))
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(Color.white.opacity(0.10), lineWidth: 1)
        )
    }

    // MARK: - Filters & Search

    private func filterAndSearchBar(counts: IncidentCounts) -> some View {
        VStack(spacing: 8) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(IncidentFilter.allCases) { f in
                        let cnt = counts.value(for: f)
                        let isSelected = store.filter == f
                        Button {
                            store.filter = f
                        } label: {
                            HStack(spacing: 4) {
                                Text(f.rawValue)
                                    .font(.system(size: 10, weight: .semibold))
                                Text("\(cnt)")
                                    .font(.system(size: 9, weight: .bold).monospacedDigit())
                                    .padding(.horizontal, 4)
                                    .padding(.vertical, 1)
                                    .background(Color.black.opacity(0.25))
                                    .clipShape(Capsule())
                            }
                            .foregroundColor(.white.opacity(isSelected ? 1.0 : 0.72))
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(filterTint(f, selected: isSelected))
                            .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            HStack(spacing: 6) {
                HStack(spacing: 6) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 10))
                        .foregroundColor(.white.opacity(0.45))

                    TextField("Cari tiket, OLT, area, PIC...", text: $store.searchText)
                        .textFieldStyle(.plain)
                        .font(.system(size: 11))
                        .foregroundColor(.white)

                    if !store.searchText.isEmpty {
                        Button {
                            store.searchText = ""
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .font(.system(size: 11))
                                .foregroundColor(.white.opacity(0.45))
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 6)
                .background(Color.white.opacity(0.07))
                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))

                Menu {
                    ForEach(IncidentSort.allCases) { option in
                        Button {
                            store.sortOption = option
                        } label: {
                            HStack {
                                Text(option.rawValue)
                                if store.sortOption == option {
                                    Image(systemName: "checkmark")
                                }
                            }
                        }
                    }
                    Divider()
                    Button("Muat 3 Contoh Tiket") {
                        store.loadSamples()
                        now = Date()
                    }
                    Button("Hapus Semua Tiket Done") {
                        store.clearResolved()
                    }
                    Button("Hapus Semua Tiket") {
                        store.clearAll()
                    }
                } label: {
                    HStack(spacing: 3) {
                        Image(systemName: "arrow.up.arrow.down")
                            .font(.system(size: 9, weight: .bold))
                        Text("Urut")
                            .font(.system(size: 10, weight: .semibold))
                    }
                    .foregroundColor(.white.opacity(0.85))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 6)
                    .background(Color.white.opacity(0.10))
                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                }
                .menuStyle(.borderlessButton)
                .fixedSize()
            }
        }
    }

    private func filterTint(_ filter: IncidentFilter, selected: Bool) -> Color {
        if !selected { return Color.white.opacity(0.08) }
        switch filter {
        case .all: return Color.blue.opacity(0.80)
        case .active: return Color.teal.opacity(0.80)
        case .critical: return Color.red.opacity(0.80)
        case .overdue: return Color.purple.opacity(0.85)
        case .paused: return Color.orange.opacity(0.85)
        case .resolved: return Color.green.opacity(0.80)
        }
    }

    // MARK: - Task List (LazyVStack for 100+ Concurrent Tasks)

    @ViewBuilder
    private func taskList(visible: [Incident]) -> some View {
        if store.incidents.isEmpty {
            VStack(spacing: 12) {
                Spacer(minLength: 16)
                Image(systemName: "doc.on.clipboard")
                    .font(.system(size: 32, weight: .light))
                    .foregroundColor(.cyan.opacity(0.75))

                Text("Siap Pantau 100+ Tiket SLA")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundColor(.white)

                Text("Copy teks incident atau TSHOOT lalu klik Paste (atau tekan ⌘V).\nCountdown SLA 6 jam otomatis berjalan.")
                    .font(.system(size: 11))
                    .foregroundColor(.white.opacity(0.60))
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)

                HStack(spacing: 8) {
                    Button("Paste dari Clipboard") {
                        store.pasteFromClipboard()
                        now = Date()
                    }
                    .buttonStyle(WidgetButtonStyle(tint: .blue))

                    Button("Coba 3 Contoh") {
                        store.loadSamples()
                        now = Date()
                    }
                    .buttonStyle(WidgetButtonStyle(tint: .white.opacity(0.16)))
                }
                .frame(maxWidth: 280)
                Spacer(minLength: 16)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if visible.isEmpty {
            VStack(spacing: 10) {
                Spacer()
                Text("Tidak ada tiket sesuai filter/pencarian.")
                    .font(.system(size: 12))
                    .foregroundColor(.white.opacity(0.60))
                Button("Reset Filter") {
                    store.filter = .all
                    store.searchText = ""
                }
                .buttonStyle(WidgetButtonStyle(tint: .white.opacity(0.16)))
                .frame(width: 140)
                Spacer()
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            ScrollView(.vertical, showsIndicators: true) {
                LazyVStack(spacing: isCompactMode ? 6 : 9) {
                    ForEach(visible) { incident in
                        if isCompactMode {
                            CompactIncidentRow(
                                incident: incident,
                                now: now,
                                onTogglePause: {
                                    store.togglePause(id: incident.id, now: Date())
                                    now = Date()
                                },
                                onToggleResolve: {
                                    store.toggleResolve(id: incident.id, now: Date())
                                    now = Date()
                                },
                                onInspect: { selectedIncident = incident },
                                onDelete: { store.deleteIncident(id: incident.id) }
                            )
                        } else {
                            DetailIncidentCard(
                                incident: incident,
                                now: now,
                                onTogglePause: {
                                    store.togglePause(id: incident.id, now: Date())
                                    now = Date()
                                },
                                onToggleResolve: {
                                    store.toggleResolve(id: incident.id, now: Date())
                                    now = Date()
                                },
                                onInspect: { selectedIncident = incident },
                                onDelete: { store.deleteIncident(id: incident.id) }
                            )
                        }
                    }
                }
                .padding(.vertical, 2)
            }
        }
    }

    // MARK: - Footer

    private func footerBar(visibleCount: Int, totalCount: Int) -> some View {
        HStack {
            Text("Menampilkan \(visibleCount) dari \(totalCount) tiket")
                .font(.system(size: 9, weight: .medium))
                .foregroundColor(.white.opacity(0.45))
            Spacer()
            Text("⌘V Paste • Klik kartu untuk Detail/Edit")
                .font(.system(size: 9))
                .foregroundColor(.white.opacity(0.40))
        }
    }
}

// MARK: - Compact Row (Optimized for 100 Concurrent Tasks)

struct CompactIncidentRow: View {
    let incident: Incident
    let now: Date
    let onTogglePause: () -> Void
    let onToggleResolve: () -> Void
    let onInspect: () -> Void
    let onDelete: () -> Void

    private var accentColor: Color {
        SLAVisuals.accentColor(for: incident, at: now)
    }

    var body: some View {
        HStack(spacing: 8) {
            RoundedRectangle(cornerRadius: 2)
                .fill(accentColor)
                .frame(width: 3)

            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 5) {
                    Text(incident.kind.rawValue)
                        .font(.system(size: 8, weight: .bold))
                        .foregroundColor(.white.opacity(0.85))
                        .padding(.horizontal, 5)
                        .padding(.vertical, 2)
                        .background(Color.white.opacity(0.12))
                        .clipShape(Capsule())

                    Text(incident.ticket)
                        .font(.system(size: 9, weight: .semibold, design: .monospaced))
                        .foregroundColor(.white.opacity(0.75))
                        .lineLimit(1)

                    Spacer(minLength: 4)

                    Text(incident.badgeText(at: now))
                        .font(.system(size: 8, weight: .bold))
                        .foregroundColor(.white)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(accentColor.opacity(0.85))
                        .clipShape(Capsule())
                }

                Text(incident.title)
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundColor(.white)
                    .lineLimit(1)

                HStack(spacing: 8) {
                    Text(incident.location)
                        .font(.system(size: 9, weight: .medium))
                        .foregroundColor(.white.opacity(0.60))
                        .lineLimit(1)
                    if incident.impact > 0 {
                        Text("\(incident.impact) user")
                            .font(.system(size: 9))
                            .foregroundColor(.white.opacity(0.50))
                    }
                    if incident.pic != "-" {
                        Text("PIC: \(incident.pic)")
                            .font(.system(size: 9))
                            .foregroundColor(.white.opacity(0.50))
                            .lineLimit(1)
                    }
                }
            }
            .contentShape(Rectangle())
            .onTapGesture(perform: onInspect)

            VStack(alignment: .trailing, spacing: 4) {
                Text(incident.formattedCountdown(at: now))
                    .font(.system(size: 15, weight: .bold, design: .rounded).monospacedDigit())
                    .foregroundColor(SLAVisuals.timerColor(for: incident, at: now))
                    .lineLimit(1)

                HStack(spacing: 4) {
                    if !incident.isResolved {
                        MiniIconButton(
                            systemName: incident.isPaused ? "play.fill" : "pause.fill",
                            tint: incident.isPaused ? .green : .orange,
                            helpText: incident.isPaused ? "Resume" : "Hold",
                            action: onTogglePause
                        )
                    }
                    MiniIconButton(
                        systemName: incident.isResolved ? "arrow.clockwise" : "checkmark",
                        tint: .green,
                        helpText: incident.isResolved ? "Buka Kembali" : "Tandai Done",
                        action: onToggleResolve
                    )
                    MiniIconButton(
                        systemName: "trash",
                        tint: .red.opacity(0.85),
                        helpText: "Hapus Tiket",
                        action: onDelete
                    )
                }
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(Color.white.opacity(incident.isResolved ? 0.03 : 0.06))
        .clipShape(RoundedRectangle(cornerRadius: 11, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 11, style: .continuous)
                .strokeBorder(accentColor.opacity(incident.isOverdue(at: now) ? 0.45 : 0.16), lineWidth: 1)
        )
    }
}

// MARK: - Detail Card (Rich SLA Monitoring Card)

struct DetailIncidentCard: View {
    let incident: Incident
    let now: Date
    let onTogglePause: () -> Void
    let onToggleResolve: () -> Void
    let onInspect: () -> Void
    let onDelete: () -> Void

    private var accentColor: Color {
        SLAVisuals.accentColor(for: incident, at: now)
    }

    private var formattedSLAHours: String {
        if incident.slaHours.truncatingRemainder(dividingBy: 1) == 0 {
            return "\(Int(incident.slaHours))"
        }
        return String(format: "%.1f", incident.slaHours)
    }

    private var countdownCaption: String {
        if incident.isResolved { return "TIKET SELESAI" }
        if incident.isPaused { return "COUNTDOWN DITAHAN" }
        if incident.isOverdue(at: now) { return "OVER SLA (TERLEWAT)" }
        return "SISA WAKTU SLA (\(formattedSLAHours) JAM)"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            VStack(alignment: .leading, spacing: 8) {
                // Top bar: Kind + Ticket + Status Pill
                HStack(spacing: 6) {
                    Text(incident.kind.rawValue)
                        .font(.system(size: 8, weight: .bold, design: .rounded))
                        .foregroundColor(.cyan)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 3)
                        .background(Color.cyan.opacity(0.15))
                        .clipShape(Capsule())

                    Text(incident.ticket)
                        .font(.system(size: 10, weight: .medium, design: .monospaced))
                        .foregroundColor(.white.opacity(0.68))
                        .lineLimit(1)

                    Spacer()

                    Text(incident.badgeText(at: now))
                        .font(.system(size: 9, weight: .bold))
                        .foregroundColor(.white)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(accentColor)
                        .clipShape(Capsule())
                }

                // Title & Countdown side by side for space efficiency
                HStack(alignment: .center, spacing: 10) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(incident.title)
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundColor(.white)
                            .lineLimit(2)
                            .fixedSize(horizontal: false, vertical: true)

                        Text("Open \(SLAFormatters.dateTimeWIB.string(from: incident.openedAt)) • \(incident.openTimeSource.rawValue)")
                            .font(.system(size: 9))
                            .foregroundColor(.white.opacity(0.48))
                            .lineLimit(1)
                    }

                    Spacer(minLength: 4)

                    VStack(alignment: .trailing, spacing: 2) {
                        Text(countdownCaption)
                            .font(.system(size: 8, weight: .bold))
                            .foregroundColor(.white.opacity(0.55))
                            .lineLimit(1)
                        Text(incident.formattedCountdown(at: now))
                            .font(.system(size: 24, weight: .bold, design: .rounded).monospacedDigit())
                            .foregroundColor(SLAVisuals.timerColor(for: incident, at: now))
                            .minimumScaleFactor(0.75)
                            .lineLimit(1)
                    }
                }

                // SLA Progress Bar
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Capsule()
                            .fill(Color.white.opacity(0.10))
                        Capsule()
                            .fill(accentColor)
                            .frame(width: max(4, geo.size.width * CGFloat(incident.elapsedProgress(at: now))))
                    }
                }
                .frame(height: 3)

                // Metrics Grid
                HStack(alignment: .top, spacing: 10) {
                    metric("AREA", incident.location, alignment: .leading)
                    Spacer(minLength: 4)
                    metric("IMPACT", incident.impact > 0 ? "\(incident.impact) user" : "-", alignment: .leading)
                    Spacer(minLength: 4)
                    metric(
                        "DEADLINE",
                        SLAFormatters.timeWIB.string(from: incident.effectiveDeadline(at: now)),
                        alignment: .trailing
                    )
                }

                HStack(alignment: .top, spacing: 10) {
                    metric("DEVICE", incident.device, alignment: .leading)
                    if incident.portPon != "-" {
                        Spacer(minLength: 4)
                        metric("PORT / PON", incident.portPon, alignment: .leading)
                    }
                    Spacer(minLength: 4)
                    metric("PIC", incident.tim != "-" ? "\(incident.pic) (\(incident.tim))" : incident.pic, alignment: .trailing)
                }

                if !incident.latestUpdate.isEmpty {
                    Text(incident.latestUpdate)
                        .font(.system(size: 9))
                        .foregroundColor(.white.opacity(0.58))
                        .lineLimit(1)
                        .padding(.horizontal, 7)
                        .padding(.vertical, 4)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.black.opacity(0.24))
                        .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
                }
            }
            .contentShape(Rectangle())
            .onTapGesture(perform: onInspect)

            // Action Buttons
            HStack(spacing: 6) {
                if !incident.isResolved {
                    Button(incident.isPaused ? "Resume" : "Hold") {
                        onTogglePause()
                    }
                    .buttonStyle(WidgetButtonStyle(tint: incident.isPaused ? .green : .orange))
                }

                Button(incident.isResolved ? "Reopen" : "Done") {
                    onToggleResolve()
                }
                .buttonStyle(WidgetButtonStyle(tint: incident.isResolved ? .blue : .teal))

                Button("Detail") {
                    onInspect()
                }
                .buttonStyle(WidgetButtonStyle(tint: .white.opacity(0.15)))

                Button {
                    onDelete()
                } label: {
                    Image(systemName: "trash")
                        .font(.system(size: 10, weight: .bold))
                        .foregroundColor(.white.opacity(0.85))
                        .frame(width: 28, height: 26)
                        .background(Color.red.opacity(0.32))
                        .clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
                }
                .buttonStyle(.plain)
                .help("Hapus Tiket")
            }
        }
        .padding(11)
        .background(Color.white.opacity(incident.isResolved ? 0.03 : 0.06))
        .clipShape(RoundedRectangle(cornerRadius: 13, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 13, style: .continuous)
                .strokeBorder(accentColor.opacity(incident.isOverdue(at: now) ? 0.50 : 0.16), lineWidth: 1)
        )
    }

    private func metric(_ label: String, _ value: String, alignment: HorizontalAlignment) -> some View {
        VStack(alignment: alignment, spacing: 2) {
            Text(label)
                .font(.system(size: 7.5, weight: .bold))
                .foregroundColor(.white.opacity(0.42))
            Text(value)
                .font(.system(size: 10, weight: .semibold))
                .foregroundColor(.white.opacity(0.90))
                .lineLimit(1)
        }
    }
}

// MARK: - Detail & Edit Sheet

struct IncidentDetailSheet: View {
    @Environment(\.dismiss) private var dismiss

    @State private var draft: Incident
    let now: Date
    let onSave: (Incident) -> Void
    let onDelete: (UUID) -> Void

    @State private var impactText: String
    @State private var slaHoursText: String

    init(
        incident: Incident,
        now: Date,
        onSave: @escaping (Incident) -> Void,
        onDelete: @escaping (UUID) -> Void
    ) {
        self._draft = State(initialValue: incident)
        self.now = now
        self.onSave = onSave
        self.onDelete = onDelete
        self._impactText = State(initialValue: "\(incident.impact)")
        self._slaHoursText = State(initialValue: String(format: "%.1f", incident.slaHours))
    }

    var body: some View {
        VStack(spacing: 12) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("DETAIL & EDIT TIKET")
                        .font(.system(size: 11, weight: .bold, design: .rounded))
                        .tracking(1.0)
                        .foregroundColor(.cyan)
                    Text(draft.ticket)
                        .font(.system(size: 13, weight: .bold, design: .monospaced))
                        .foregroundColor(.white)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 2) {
                    Text(draft.formattedCountdown(at: now))
                        .font(.system(size: 15, weight: .bold, design: .rounded).monospacedDigit())
                        .foregroundColor(SLAVisuals.timerColor(for: draft, at: now))
                    Text("Deadline: \(SLAFormatters.dateTimeWIB.string(from: draft.effectiveDeadline(at: now)))")
                        .font(.system(size: 9))
                        .foregroundColor(.white.opacity(0.55))
                }
                Button("Tutup") { dismiss() }
                    .buttonStyle(WidgetButtonStyle(tint: .white.opacity(0.16)))
                    .frame(width: 68)
            }

            Divider()

            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    editField("Judul / Deskripsi", text: $draft.title)

                    HStack(spacing: 8) {
                        editField("No. Tiket Utama", text: $draft.ticket)
                        editField("Tiket Sekunder", text: $draft.secondaryTicket)
                    }

                    HStack(spacing: 8) {
                        editField("Area / Lokasi", text: $draft.location)
                        editField("Status", text: $draft.status)
                    }

                    HStack(spacing: 8) {
                        editField("Device / OLT", text: $draft.device)
                        editField("CRT / CID", text: $draft.crt)
                    }

                    editField("PORT / PON", text: $draft.portPon)

                    HStack(spacing: 8) {
                        editField("PIC", text: $draft.pic)
                        editField("Tim", text: $draft.tim)
                    }

                    HStack(spacing: 8) {
                        editField("Impact (user)", text: $impactText)
                        editField("SLA (jam)", text: $slaHoursText)
                    }

                    VStack(alignment: .leading, spacing: 4) {
                        Text("OPEN DATE/TIME (Sumber: \(draft.openTimeSource.rawValue))")
                            .font(.system(size: 9, weight: .bold))
                            .foregroundColor(.white.opacity(0.55))
                        DatePicker(
                            "",
                            selection: $draft.openedAt,
                            displayedComponents: [.date, .hourAndMinute]
                        )
                        .labelsHidden()
                        .onChange(of: draft.openedAt) { _ in
                            draft.openTimeSource = .manual
                        }
                    }

                    if !draft.contact.isEmpty {
                        readonlyBlock("KONTAK SITE", content: draft.contact)
                    }

                    if !draft.address.isEmpty {
                        readonlyBlock("ALAMAT", content: draft.address)
                    }

                    if !draft.complaints.isEmpty {
                        readonlyBlock("LIST USER COMPLAINT (\(draft.complaints.count))", content: draft.complaints.joined(separator: "\n"))
                    }

                    if !draft.actionItems.isEmpty {
                        readonlyBlock("ACTION ITEMS (\(draft.actionItems.count))", content: draft.actionItems.joined(separator: "\n"))
                    }

                    if !draft.rawText.isEmpty {
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text("TEKS ASLI (RAW)")
                                    .font(.system(size: 9, weight: .bold))
                                    .foregroundColor(.white.opacity(0.55))
                                Spacer()
                                Button("Copy Raw") {
                                    NSPasteboard.general.clearContents()
                                    NSPasteboard.general.setString(draft.rawText, forType: .string)
                                }
                                .buttonStyle(.plain)
                                .font(.system(size: 10, weight: .semibold))
                                .foregroundColor(.cyan)
                            }
                            Text(draft.rawText)
                                .font(.system(size: 10, design: .monospaced))
                                .foregroundColor(.white.opacity(0.75))
                                .textSelection(.enabled)
                                .padding(8)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(Color.black.opacity(0.35))
                                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                        }
                    }
                }
                .padding(.vertical, 4)
            }

            Divider()

            HStack(spacing: 8) {
                Button("Hapus Tiket") {
                    onDelete(draft.id)
                    dismiss()
                }
                .buttonStyle(WidgetButtonStyle(tint: .red.opacity(0.75)))
                .frame(width: 110)

                Spacer()

                Button("Simpan Perubahan") {
                    if let parsedImpact = Int(impactText.trimmingCharacters(in: .whitespaces)) {
                        draft.impact = max(0, parsedImpact)
                    }
                    if let parsedSLA = Double(slaHoursText.replacingOccurrences(of: ",", with: ".").trimmingCharacters(in: .whitespaces)),
                       parsedSLA > 0 {
                        draft.slaHours = parsedSLA
                    }
                    onSave(draft)
                    dismiss()
                }
                .buttonStyle(WidgetButtonStyle(tint: .blue))
                .frame(width: 160)
            }
        }
        .padding(16)
        .frame(width: 480, height: 560)
        .background(Color(red: 0.08, green: 0.10, blue: 0.15))
        .preferredColorScheme(.dark)
    }

    private func editField(_ label: String, text: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label.uppercased())
                .font(.system(size: 8.5, weight: .bold))
                .foregroundColor(.white.opacity(0.55))
            TextField(label, text: text)
                .textFieldStyle(.plain)
                .font(.system(size: 11))
                .foregroundColor(.white)
                .padding(.horizontal, 8)
                .padding(.vertical, 6)
                .background(Color.white.opacity(0.08))
                .clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
        }
    }

    private func readonlyBlock(_ title: String, content: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.system(size: 9, weight: .bold))
                .foregroundColor(.white.opacity(0.55))
            Text(content)
                .font(.system(size: 10.5))
                .foregroundColor(.white.opacity(0.85))
                .textSelection(.enabled)
                .padding(8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.white.opacity(0.05))
                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        }
    }
}

// MARK: - Shared Styling & Button Components

enum SLAVisuals {
    static func accentColor(for incident: Incident, at now: Date) -> Color {
        if incident.isResolved { return .green }
        if incident.isPaused { return .orange }
        if incident.isOverdue(at: now) { return Color(red: 0.72, green: 0.34, blue: 0.98) }
        if incident.isCritical(at: now) { return Color(red: 0.96, green: 0.28, blue: 0.28) }
        if incident.isWarning(at: now) { return Color(red: 0.95, green: 0.72, blue: 0.16) }
        return Color(red: 0.22, green: 0.65, blue: 0.98)
    }

    static func timerColor(for incident: Incident, at now: Date) -> Color {
        if incident.isResolved { return .green }
        if incident.isPaused { return .orange }
        if incident.isOverdue(at: now) { return Color(red: 0.84, green: 0.52, blue: 1.0) }
        if incident.isCritical(at: now) { return Color(red: 1.0, green: 0.42, blue: 0.42) }
        if incident.isWarning(at: now) { return Color(red: 1.0, green: 0.84, blue: 0.32) }
        return .white
    }
}

struct HeaderIconButton: View {
    let systemName: String
    let tint: Color
    let helpText: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: systemName)
                .font(.system(size: 10, weight: .bold))
                .foregroundColor(.white)
                .frame(width: 24, height: 24)
                .background(tint)
                .clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
        }
        .buttonStyle(.plain)
        .help(helpText)
    }
}

struct MiniIconButton: View {
    let systemName: String
    let tint: Color
    let helpText: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: systemName)
                .font(.system(size: 9, weight: .bold))
                .foregroundColor(.white)
                .frame(width: 22, height: 20)
                .background(tint.opacity(0.80))
                .clipShape(RoundedRectangle(cornerRadius: 5, style: .continuous))
        }
        .buttonStyle(.plain)
        .help(helpText)
    }
}

struct WidgetButtonStyle: ButtonStyle {
    let tint: Color

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 10, weight: .bold))
            .foregroundColor(.white)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
            .background(tint.opacity(configuration.isPressed ? 0.55 : 0.85))
            .clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
    }
}
