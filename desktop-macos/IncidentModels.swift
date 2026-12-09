import Foundation
import AppKit
import Combine

enum IncidentKind: String, Codable, CaseIterable {
    case fishbone = "FISHBONE"
    case tshoot = "TSHOOT"
    case incident = "INCIDENT"
    case general = "TIKET"
}

enum OpenTimeSource: String, Codable {
    case explicitField = "Open Date/Time"
    case logTimestamp = "Log Awal"
    case ticketId = "ID Tiket"
    case pasteTime = "Waktu Paste"
    case manual = "Manual"
}

enum IncidentFilter: String, CaseIterable, Identifiable {
    case all = "Semua"
    case active = "Aktif"
    case critical = "≤1 Jam"
    case overdue = "Over SLA"
    case paused = "Hold"
    case resolved = "Done"

    var id: String { rawValue }
}

enum IncidentSort: String, CaseIterable, Identifiable {
    case mostUrgent = "Paling Kritis"
    case newest = "Terbaru"
    case ticketAsc = "No. Tiket"

    var id: String { rawValue }
}

struct Incident: Identifiable, Codable, Equatable {
    static let defaultSLAHours: Double = 6.0

    var id: UUID = UUID()
    var kind: IncidentKind = .incident
    var title: String
    var ticket: String
    var secondaryTicket: String = ""
    var crt: String = ""
    var location: String = "-"
    var address: String = ""
    var device: String = "-"
    var portPon: String = "-"
    var impact: Int = 1
    var pic: String = "-"
    var tim: String = "-"
    var contact: String = ""
    var openedAt: Date
    var openTimeSource: OpenTimeSource = .explicitField
    var slaHours: Double = Incident.defaultSLAHours
    var status: String = "DOWN"
    var complaints: [String] = []
    var actionItems: [String] = []
    var rawText: String = ""

    var isPaused: Bool = false
    var pausedSeconds: TimeInterval = 0
    var pauseStartedAt: Date? = nil
    var isResolved: Bool = false
    var resolvedAt: Date? = nil

    var createdAt: Date = Date()
    var updatedAt: Date = Date()

    var slaDuration: TimeInterval {
        max(60, slaHours * 3600)
    }

    var baseDeadline: Date {
        openedAt.addingTimeInterval(slaDuration)
    }

    /// Positive means time remaining before SLA expires; <= 0 means over SLA.
    func signedRemaining(at now: Date) -> TimeInterval {
        let referenceDate: Date
        if isResolved, let resolvedAt = resolvedAt {
            referenceDate = resolvedAt
        } else if isPaused, let pauseStart = pauseStartedAt {
            referenceDate = pauseStart
        } else {
            referenceDate = now
        }
        return baseDeadline.timeIntervalSince(referenceDate) + pausedSeconds
    }

    func effectiveDeadline(at now: Date) -> Date {
        let livePause: TimeInterval
        if isPaused, let pauseStart = pauseStartedAt, !isResolved {
            livePause = max(0, now.timeIntervalSince(pauseStart))
        } else {
            livePause = 0
        }
        return baseDeadline.addingTimeInterval(pausedSeconds + livePause)
    }

    func isOverdue(at now: Date) -> Bool {
        !isResolved && signedRemaining(at: now) <= 0
    }

    func isCritical(at now: Date) -> Bool {
        guard !isResolved && !isPaused else { return false }
        let rem = signedRemaining(at: now)
        return rem > 0 && rem <= 3600
    }

    func isWarning(at now: Date) -> Bool {
        guard !isResolved && !isPaused else { return false }
        let rem = signedRemaining(at: now)
        return rem > 3600 && rem <= 7200
    }

    /// Elapsed fraction between 0.0 and 1.0
    func elapsedProgress(at now: Date) -> Double {
        let rem = signedRemaining(at: now)
        let elapsed = slaDuration - rem
        return min(1.0, max(0.0, elapsed / slaDuration))
    }

    var latestUpdate: String {
        actionItems.last ?? ""
    }

    var normalizedTicketKey: String {
        let trimmed = ticket.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        return trimmed == "-" ? "" : trimmed
    }

    func formattedCountdown(at now: Date) -> String {
        let rem = signedRemaining(at: now)
        if rem > 0 {
            let total = Int(ceil(rem))
            return SLAFormatters.formatHMS(total)
        } else {
            let over = Int(floor(-rem))
            return "+\(SLAFormatters.formatHMS(over))"
        }
    }

    func badgeText(at now: Date) -> String {
        if isResolved { return "DONE" }
        if isPaused { return isOverdue(at: now) ? "HOLD (OVER)" : "HOLD" }
        if isOverdue(at: now) { return "OVER SLA" }
        return status.isEmpty ? "DOWN" : status
    }

    func matches(query: String) -> Bool {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if q.isEmpty { return true }
        return title.lowercased().contains(q)
            || ticket.lowercased().contains(q)
            || secondaryTicket.lowercased().contains(q)
            || crt.lowercased().contains(q)
            || location.lowercased().contains(q)
            || device.lowercased().contains(q)
            || portPon.lowercased().contains(q)
            || pic.lowercased().contains(q)
            || tim.lowercased().contains(q)
            || status.lowercased().contains(q)
            || kind.rawValue.lowercased().contains(q)
    }
}

enum SLAFormatters {
    static let jakartaTimeZone = TimeZone(identifier: "Asia/Jakarta") ?? TimeZone(secondsFromGMT: 7 * 3600)!

    static let timeWIB: DateFormatter = {
        let df = DateFormatter()
        df.calendar = Calendar(identifier: .gregorian)
        df.locale = Locale(identifier: "en_US_POSIX")
        df.timeZone = jakartaTimeZone
        df.dateFormat = "HH:mm 'WIB'"
        return df
    }()

    static let dateTimeWIB: DateFormatter = {
        let df = DateFormatter()
        df.calendar = Calendar(identifier: .gregorian)
        df.locale = Locale(identifier: "en_US_POSIX")
        df.timeZone = jakartaTimeZone
        df.dateFormat = "dd/MM HH:mm 'WIB'"
        return df
    }()

    static let fullDateTimeWIB: DateFormatter = {
        let df = DateFormatter()
        df.calendar = Calendar(identifier: .gregorian)
        df.locale = Locale(identifier: "en_US_POSIX")
        df.timeZone = jakartaTimeZone
        df.dateFormat = "yyyy-MM-dd HH:mm:ss 'WIB'"
        return df
    }()

    static func formatHMS(_ totalSeconds: Int) -> String {
        let safe = max(0, totalSeconds)
        let hours = safe / 3600
        let minutes = (safe % 3600) / 60
        let seconds = safe % 60
        return String(format: "%02d:%02d:%02d", hours, minutes, seconds)
    }
}

struct IngestResult {
    let added: Int
    let updated: Int
    let firstTicket: String?
}

struct IncidentCounts {
    let all: Int
    let active: Int
    let critical: Int
    let overdue: Int
    let paused: Int
    let resolved: Int

    func value(for filter: IncidentFilter) -> Int {
        switch filter {
        case .all: return all
        case .active: return active
        case .critical: return critical
        case .overdue: return overdue
        case .paused: return paused
        case .resolved: return resolved
        }
    }
}

final class IncidentStore: ObservableObject {
    @Published var incidents: [Incident] = []
    @Published var filter: IncidentFilter = .all
    @Published var sortOption: IncidentSort = .mostUrgent
    @Published var searchText: String = ""
    @Published var bannerMessage: String? = nil
    @Published var bannerIsError: Bool = false
    @Published var lastMutationAt: Date = Date()

    private var saveWorkItem: DispatchWorkItem?
    private var bannerWorkItem: DispatchWorkItem?
    private let storageURL: URL

    init() {
        let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        let folder = appSupport.appendingPathComponent("FiberStarSLADesktop", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        self.storageURL = folder.appendingPathComponent("incidents.json")
        loadFromDisk()
    }

    // MARK: - Paste & Ingest

    @discardableResult
    func pasteFromClipboard() -> IngestResult {
        guard let text = NSPasteboard.general.string(forType: .string),
              !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            showBanner("Clipboard kosong atau tidak berisi teks tiket.", isError: true)
            return IngestResult(added: 0, updated: 0, firstTicket: nil)
        }
        return ingest(rawText: text)
    }

    @discardableResult
    func ingest(rawText: String, now: Date = Date()) -> IngestResult {
        let parsedList = TicketParser.parseAll(rawText, fallbackNow: now)
        guard !parsedList.isEmpty else {
            showBanner("Format teks tidak terbaca. Pastikan teks tiket valid.", isError: true)
            return IngestResult(added: 0, updated: 0, firstTicket: nil)
        }

        var added = 0
        var updated = 0

        for parsed in parsedList {
            let key = parsed.normalizedTicketKey
            if !key.isEmpty, let idx = incidents.firstIndex(where: { $0.normalizedTicketKey == key }) {
                var existing = incidents[idx]
                existing.kind = parsed.kind
                if !parsed.title.isEmpty { existing.title = parsed.title }
                if !parsed.secondaryTicket.isEmpty { existing.secondaryTicket = parsed.secondaryTicket }
                if !parsed.crt.isEmpty { existing.crt = parsed.crt }
                if parsed.location != "-" { existing.location = parsed.location }
                if !parsed.address.isEmpty { existing.address = parsed.address }
                if parsed.device != "-" { existing.device = parsed.device }
                if parsed.portPon != "-" { existing.portPon = parsed.portPon }
                if parsed.impact > 0 { existing.impact = parsed.impact }
                if parsed.pic != "-" { existing.pic = parsed.pic }
                if parsed.tim != "-" { existing.tim = parsed.tim }
                if !parsed.contact.isEmpty { existing.contact = parsed.contact }
                if parsed.openTimeSource == .explicitField || existing.openTimeSource == .pasteTime {
                    existing.openedAt = parsed.openedAt
                    existing.openTimeSource = parsed.openTimeSource
                }
                existing.status = parsed.status
                if !parsed.complaints.isEmpty { existing.complaints = parsed.complaints }
                if !parsed.actionItems.isEmpty { existing.actionItems = parsed.actionItems }
                existing.rawText = parsed.rawText
                if parsed.isResolved && !existing.isResolved {
                    existing.isResolved = true
                    existing.resolvedAt = now
                }
                existing.updatedAt = now
                incidents[idx] = existing
                updated += 1
            } else {
                incidents.insert(parsed, at: 0)
                added += 1
            }
        }

        if added > 0 && (filter == .resolved || filter == .paused) {
            filter = .all
        }
        lastMutationAt = now
        scheduleSave()

        let firstTicket = parsedList.first?.ticket
        if added > 0 && updated > 0 {
            showBanner("+\(added) tiket baru, \(updated) tiket diperbarui.", isError: false)
        } else if added == 1, let code = firstTicket, !code.isEmpty, code != "-" {
            showBanner("Countdown 6 jam dimulai: \(code)", isError: false)
        } else if added > 0 {
            showBanner("+\(added) tiket ditambahkan & countdown dimulai.", isError: false)
        } else if updated == 1, let code = firstTicket, !code.isEmpty {
            showBanner("Tiket \(code) diperbarui.", isError: false)
        } else {
            showBanner("\(updated) tiket diperbarui.", isError: false)
        }

        return IngestResult(added: added, updated: updated, firstTicket: firstTicket)
    }

    // MARK: - Task Mutations

    func togglePause(id: UUID, now: Date = Date()) {
        guard let idx = incidents.firstIndex(where: { $0.id == id }) else { return }
        guard !incidents[idx].isResolved else { return }

        if incidents[idx].isPaused {
            if let start = incidents[idx].pauseStartedAt {
                incidents[idx].pausedSeconds += max(0, now.timeIntervalSince(start))
            }
            incidents[idx].pauseStartedAt = nil
            incidents[idx].isPaused = false
        } else {
            incidents[idx].pauseStartedAt = now
            incidents[idx].isPaused = true
        }
        incidents[idx].updatedAt = now
        lastMutationAt = now
        scheduleSave()
    }

    func toggleResolve(id: UUID, now: Date = Date()) {
        guard let idx = incidents.firstIndex(where: { $0.id == id }) else { return }
        if incidents[idx].isResolved {
            incidents[idx].isResolved = false
            incidents[idx].resolvedAt = nil
            if incidents[idx].status == "DONE" || incidents[idx].status == "CLOSED" {
                incidents[idx].status = "DOWN"
            }
        } else {
            if incidents[idx].isPaused, let start = incidents[idx].pauseStartedAt {
                incidents[idx].pausedSeconds += max(0, now.timeIntervalSince(start))
                incidents[idx].pauseStartedAt = nil
                incidents[idx].isPaused = false
            }
            incidents[idx].isResolved = true
            incidents[idx].resolvedAt = now
        }
        incidents[idx].updatedAt = now
        lastMutationAt = now
        scheduleSave()
    }

    func updateIncident(_ updated: Incident) {
        guard let idx = incidents.firstIndex(where: { $0.id == updated.id }) else { return }
        var copy = updated
        let now = Date()
        copy.updatedAt = now
        incidents[idx] = copy
        lastMutationAt = now
        scheduleSave()
        showBanner("Perubahan tiket disimpan.", isError: false)
    }

    func deleteIncident(id: UUID) {
        incidents.removeAll { $0.id == id }
        scheduleSave()
    }

    func clearResolved() {
        let countBefore = incidents.count
        incidents.removeAll { $0.isResolved }
        let removed = countBefore - incidents.count
        if removed > 0 {
            scheduleSave()
            showBanner("\(removed) tiket Done dihapus.", isError: false)
        }
    }

    func clearAll() {
        guard !incidents.isEmpty else { return }
        incidents.removeAll()
        scheduleSave()
        showBanner("Semua tiket dibersihkan.", isError: false)
    }

    func loadSamples() {
        let samples = """
        [INCIDENT NOTIFICATION – FISHBONE - NEW] - LINK FISHBONE OLT 2 PURI11 PON 1/1/3 DOWN ((OPEN))

        Open Date/Time     : 2026-12-09 23:41:00

        Device              : BT-TNG-02-LT2-PRI11
        PORT / PON           : 1/1/3 

        Description         : LINK FISHBONE OLT 2 PURI11 PON 1/1/3 DOWN
        Impact              : 19 user 

        Ticket              : INC091226234718-01 / -
        Status              : DOWN

        Action item : 
        09-12-2026; 
        • 23:46 WIB : Hal Ini sudah di infokan ke FOP FS untuk dilakukan pengecekan dan paralel menunggu PIC yang menghandle
        23:55 dibantu list usernya om, paralel koordinasi dengan team @~NOC FIBERSTAR INCIDENT

        [INCIDENT NOTIFICATION – FISHBONE - NEW] - LINK FISHBONE OLT 1 & 2 MASPION DOWN ((OPEN))

        Open Date/Time     : 2026-12-09 22:35:00

        Device              : JK-JKT-04-LT1-MSPN
        PORT / PON           : -
        > JK-TNA-34-LT1-MSPN
        GTGH 1 PON 12

        > JK-TNA-34-LT2-MSPN
        GTGH 1 PON 7

        Description         : LINK FISHBONE OLT 1 & 2 MASPION DOWN
        Impact              : 26 user 

        Ticket              : INC091226224056-01 / T732156-091226-01
        Status              : DOWN

        *List user complaint*

        T732156-091226-01\tCRT2306135586\t\tPT. Lintas Data PrimaNetlink site Pokphand
        T1136249-091226-01\tCRT2505006607 \t\tPT. Media Sarana DataPT. Sari Coffee Indonesia Site Kemayoran
        T032267-091226-01\tCRT1903001669\t\tPT. Primacom InterbuanaBCA Rajawali
        T008093-091226-01\tCRT1909002492\tPT Iforte Solusi InfotekBCA PRJ Kemayoran

        Action item : 
        09-12-2026; 
        * 22:40 WIB : Hal Ini sudah di infokan ke FOP FS untuk dilakukan pengecekan dan paralel menunggu PIC yang menghandle
        * 22:51 CC add perwakilan
        * 22:54 WIB : Tim dalam perjalanan
        * 23:49 WIB : CC dibantu updatenya rekan @Fs Afdal
        * 23:53 team masih dalam perjalanan ke lokasi

        [TSHOOT] 
        Jabodetabek 
        T766896-091226-01
         
        Dear Team Jabodetabek,
        Mohon bantuan pengecekan dan perbaikan untuk site/user berikut ini :
        Nama        : PT. Cyberindo Aditama - (POP CBN) PT Mayora Indah Tbk - mayoraoffice4lx
        Alamat      : BT-TNG-04-PE1-PRS88 GigabitEthernet0/1/12 Jl. Daan Mogot KM. 18, Cengkareng Tim., Kecamatan Cengkareng, Jakarta Barat, DKIJakarta 11730 IDN
        CRT         : CRT2308005751
        OLT         : JK-GGP-09-SW1-MYORA
        PON         : uni1
        Telp        : +62 812-1252-4535 Pak Tiyo


        Interface   Description
        -----------------------------------------
        uni1        TO MAYORA     

        Port        Admin     Operate                Speed   Duplex  Active MAU type   State       Forced Port-Type        MTU
        ----------------------------------------------------------------------------------------------------------------------------
        uni1        enable    down(---/---)          auto    auto    1000BASE-T        Forward     ---                    9600      

        9/12/2026
        10:30 FU FOP @Dispatcher TS Jabo FS 1
        22:32 Di bantu no pic nya rekan @~customercare2 fs
        22:39 CC add PIC
        23:46 dibantu jovis dengan team cbn ya rekan @~customercare2 fs @~cc internal 2 @~C'Tech
        """
        ingest(rawText: samples)
    }

    // MARK: - Queries & Aggregates

    func counts(at now: Date) -> IncidentCounts {
        var active = 0
        var critical = 0
        var overdue = 0
        var paused = 0
        var resolved = 0

        for item in incidents {
            if item.isResolved {
                resolved += 1
            } else {
                if item.isPaused {
                    paused += 1
                } else {
                    active += 1
                    if item.isCritical(at: now) {
                        critical += 1
                    }
                }
                if item.isOverdue(at: now) {
                    overdue += 1
                }
            }
        }

        return IncidentCounts(
            all: incidents.count,
            active: active,
            critical: critical,
            overdue: overdue,
            paused: paused,
            resolved: resolved
        )
    }

    func count(for targetFilter: IncidentFilter, at now: Date) -> Int {
        counts(at: now).value(for: targetFilter)
    }

    func visibleIncidents(at now: Date) -> [Incident] {
        let filtered = incidents.filter { item in
            guard item.matches(query: searchText) else { return false }
            switch filter {
            case .all: return true
            case .active: return !item.isResolved && !item.isPaused
            case .critical: return item.isCritical(at: now)
            case .overdue: return item.isOverdue(at: now)
            case .paused: return !item.isResolved && item.isPaused
            case .resolved: return item.isResolved
            }
        }

        switch sortOption {
        case .mostUrgent:
            return filtered.sorted { lhs, rhs in
                let lhsRank = sortGroup(lhs)
                let rhsRank = sortGroup(rhs)
                if lhsRank != rhsRank { return lhsRank < rhsRank }
                let lhsRem = lhs.signedRemaining(at: now)
                let rhsRem = rhs.signedRemaining(at: now)
                if abs(lhsRem - rhsRem) > 0.5 { return lhsRem < rhsRem }
                return lhs.createdAt > rhs.createdAt
            }
        case .newest:
            return filtered.sorted { $0.updatedAt > $1.updatedAt }
        case .ticketAsc:
            return filtered.sorted { $0.ticket.localizedStandardCompare($1.ticket) == .orderedAscending }
        }
    }

    func mostUrgentActive(at now: Date) -> Incident? {
        incidents
            .filter { !$0.isResolved && !$0.isPaused }
            .min { $0.signedRemaining(at: now) < $1.signedRemaining(at: now) }
    }

    private func sortGroup(_ incident: Incident) -> Int {
        if incident.isResolved { return 2 }
        if incident.isPaused { return 1 }
        return 0
    }

    // MARK: - Banner & Persistence

    func showBanner(_ message: String, isError: Bool) {
        bannerWorkItem?.cancel()
        bannerMessage = message
        bannerIsError = isError
        let work = DispatchWorkItem { [weak self] in
            self?.bannerMessage = nil
        }
        bannerWorkItem = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 4.0, execute: work)
    }

    private func scheduleSave() {
        saveWorkItem?.cancel()
        let snapshot = incidents
        let url = storageURL
        let work = DispatchWorkItem {
            let encoder = JSONEncoder()
            encoder.dateEncodingStrategy = .iso8601
            if let data = try? encoder.encode(snapshot) {
                try? data.write(to: url, options: .atomic)
            }
        }
        saveWorkItem = work
        DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + 0.25, execute: work)
    }

    private func loadFromDisk() {
        guard let data = try? Data(contentsOf: storageURL) else { return }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        if let loaded = try? decoder.decode([Incident].self, from: data) {
            incidents = loaded
        }
    }
}
