import Foundation

enum TicketParser {
    // MARK: - Precompiled Regexes (Swift 5.0 compatible, fast for 100+ bulk tickets)

    private static let whatsappPrefixRegex = try! NSRegularExpression(
        pattern: #"^\[\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}[,\s]+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\]\s*[^:\n]{1,40}:\s*"#,
        options: []
    )

    private static let blockStartRegex = try! NSRegularExpression(
        pattern: #"^\[(?:INCIDENT\b|TSHOOT\b|TROUBLESHOOT\b|GANGGUAN\b|TICKET\b)"#,
        options: [.caseInsensitive]
    )

    private static let incTicketRegex = try! NSRegularExpression(
        pattern: #"\bINC\d{6,}(?:-\d+)?\b"#,
        options: [.caseInsensitive]
    )

    private static let tTicketRegex = try! NSRegularExpression(
        pattern: #"\bT\d{4,}-\d{6}-\d{2}\b"#,
        options: [.caseInsensitive]
    )

    private static let crtRegex = try! NSRegularExpression(
        pattern: #"\bCRT\d{6,}\b"#,
        options: [.caseInsensitive]
    )

    private static let incTimestampRegex = try! NSRegularExpression(
        pattern: #"^INC(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})"#,
        options: [.caseInsensitive]
    )

    private static let tTicketDateRegex = try! NSRegularExpression(
        pattern: #"^T\d{4,}-(\d{2})(\d{2})(\d{2})-\d{2}"#,
        options: [.caseInsensitive]
    )

    private static let isoDateTimeRegex = try! NSRegularExpression(
        pattern: #"(\d{4})[/\-](\d{1,2})[/\-](\d{1,2})[T\s]+(\d{1,2})[:.](\d{2})(?::(\d{2}))?"#,
        options: []
    )

    private static let dmyDateTimeRegex = try! NSRegularExpression(
        pattern: #"(\d{1,2})[/\-](\d{1,2})[/\-](20\d{2})\s+(\d{1,2})[:.](\d{2})(?::(\d{2}))?"#,
        options: []
    )

    private static let dmyDateOnlyLineRegex = try! NSRegularExpression(
        pattern: #"^(\d{1,2})[/\-](\d{1,2})[/\-](20\d{2})\s*[;:]?$"#,
        options: []
    )

    private static let isoDateOnlyLineRegex = try! NSRegularExpression(
        pattern: #"^(20\d{2})[/\-](\d{1,2})[/\-](\d{1,2})\s*[;:]?$"#,
        options: []
    )

    private static let timelineEntryRegex = try! NSRegularExpression(
        pattern: #"^(?:[•*\-–]\s*)?(\d{1,2})[:.](\d{2})(?::(\d{2}))?(?!\d)(?=\s|$|:|\-)(?:\s*(?:WIB|WITA|WIT))?\s*(?:[:\-–]\s*)?(.+)?$"#,
        options: [.caseInsensitive]
    )

    private static let mentionRegex = try! NSRegularExpression(
        pattern: #"(?:^|\s)@~?([A-Za-z0-9][A-Za-z0-9 '._\-]{1,35}?)(?=\s+@|$|,|;|\n)"#,
        options: []
    )

    private static let impactNumberRegex = try! NSRegularExpression(
        pattern: #"(\d+)"#,
        options: []
    )

    private static let fishboneSiteRegex = try! NSRegularExpression(
        pattern: #"\bOLT\s+(?:(?:\d+\s*(?:(?:&|,|/|\bDAN\b)\s*\d+\s*)*))?([A-Z][A-Z0-9\-_ ]{1,30}?)(?=\s+(?:PON|PORT|DOWN|UP|FLAP|LOS|INTERMITTENT|DEGRADASI)\b|$)"#,
        options: [.caseInsensitive]
    )

    private static let headerStripSuffixRegex = try! NSRegularExpression(
        pattern: #"\s*\(\(([^)]+)\)\)\s*$"#,
        options: []
    )

    // MARK: - Public Entry Point

    static func parseAll(_ raw: String, fallbackNow: Date = Date()) -> [Incident] {
        let normalized = normalize(raw)
        let trimmed = normalized.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return [] }

        let blocks = splitIntoBlocks(trimmed)
        return blocks.compactMap { parseSingleBlock($0, fallbackNow: fallbackNow) }
    }

    // MARK: - Normalization & Multi-Ticket Splitting

    static func normalize(_ raw: String) -> String {
        raw
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\r", with: "\n")
            .replacingOccurrences(of: "\u{00A0}", with: " ")
            .replacingOccurrences(of: "\u{200B}", with: "")
            .replacingOccurrences(of: "\u{FEFF}", with: "")
    }

    private static func stripWhatsAppPrefix(_ line: String) -> String {
        let ns = line as NSString
        let range = NSRange(location: 0, length: ns.length)
        if let match = whatsappPrefixRegex.firstMatch(in: line, options: [], range: range) {
            return ns.substring(from: match.range.location + match.range.length)
        }
        return line
    }

    private static func splitIntoBlocks(_ text: String) -> [String] {
        let rawLines = text.components(separatedBy: "\n")
        var headerIndices: [Int] = []

        for (index, rawLine) in rawLines.enumerated() {
            let cleaned = stripWhatsAppPrefix(rawLine.trimmingCharacters(in: .whitespaces))
            if firstMatch(blockStartRegex, in: cleaned) != nil {
                headerIndices.append(index)
            }
        }

        if headerIndices.count >= 2 {
            var blocks: [String] = []
            for i in 0..<headerIndices.count {
                let start = headerIndices[i]
                let end = (i + 1 < headerIndices.count) ? headerIndices[i + 1] : rawLines.count
                let slice = rawLines[start..<end].joined(separator: "\n")
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                if !slice.isEmpty {
                    blocks.append(slice)
                }
            }
            return blocks
        }

        if headerIndices.count == 1 {
            let start = headerIndices[0]
            let slice = rawLines[start..<rawLines.count].joined(separator: "\n")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            return slice.isEmpty ? [] : [slice]
        }

        // No bracketed headers: check if user pasted a bare list of ticket IDs (one per line)
        let nonEmptyLines = rawLines
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }

        if nonEmptyLines.count >= 2 {
            let allBareTickets = nonEmptyLines.allSatisfy { line in
                !line.contains(":") && (extractFirstTicket(in: line) != nil) && line.count <= 80
            }
            if allBareTickets {
                return nonEmptyLines
            }
        }

        return [text]
    }

    // MARK: - Single Block Parser

    private enum ParseSection {
        case header
        case complaints
        case diagnostics
        case actionItems
    }

    private static func parseSingleBlock(_ block: String, fallbackNow: Date) -> Incident? {
        let lines = block.components(separatedBy: "\n").map { stripWhatsAppPrefix($0) }
        guard let firstNonEmpty = lines.first(where: { !$0.trimmingCharacters(in: .whitespaces).isEmpty }) else {
            return nil
        }

        let headerLine = firstNonEmpty.trimmingCharacters(in: .whitespaces)
        let upperHeader = headerLine.uppercased()

        let kind: IncidentKind
        if upperHeader.contains("[TSHOOT") || upperHeader.contains("[TROUBLESHOOT") {
            kind = .tshoot
        } else if upperHeader.contains("FISHBONE") {
            kind = .fishbone
        } else if upperHeader.hasPrefix("[INCIDENT") {
            kind = .incident
        } else {
            kind = .general
        }

        // Extract optional ((OPEN)) / ((CLOSED)) tag and title from header line
        var headerStateTag: String? = nil
        var headerTitle: String = ""
        if let bracketEnd = headerLine.firstIndex(of: "]") {
            let afterBracket = String(headerLine[headerLine.index(after: bracketEnd)...])
                .trimmingCharacters(in: .whitespaces)
            var cleaned = afterBracket
            if cleaned.hasPrefix("-") || cleaned.hasPrefix("–") || cleaned.hasPrefix(":") {
                cleaned = String(cleaned.dropFirst()).trimmingCharacters(in: .whitespaces)
            }
            if let tagMatch = firstMatch(headerStripSuffixRegex, in: cleaned) {
                headerStateTag = captureGroup(1, from: tagMatch, in: cleaned)?.uppercased()
                let ns = cleaned as NSString
                cleaned = ns.replacingCharacters(in: tagMatch.range, with: "")
                    .trimmingCharacters(in: .whitespaces)
            }
            headerTitle = cleaned
        }

        // Key-value storage & sections
        var fields: [String: String] = [:]
        var portPonExtraLines: [String] = []
        var complaints: [String] = []
        var actionItems: [String] = []
        var section: ParseSection = .header
        var lastKey: String? = nil

        var tshootArea: String? = nil
        var tshootTicket: String? = nil
        var detectedPortStatus: String? = nil

        var currentLogDate: (year: Int, month: Int, day: Int)? = nil
        var earliestLogDate: Date? = nil
        var mentions: [String] = []

        var seenKeyValue = false

        for (idx, rawLine) in lines.enumerated() {
            let trimmed = rawLine.trimmingCharacters(in: .whitespaces)

            if trimmed.isEmpty {
                continue
            }

            // Collect @mentions across the whole block
            let foundMentions = extractMentions(in: trimmed)
            if !foundMentions.isEmpty {
                mentions.append(contentsOf: foundMentions)
            }

            // Section triggers
            let normalizedSectionHeading = trimmed
                .replacingOccurrences(of: "*", with: "")
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .lowercased()

            if normalizedSectionHeading.hasPrefix("list user complaint")
                || normalizedSectionHeading.hasPrefix("list complaint")
                || normalizedSectionHeading.hasPrefix("user complaint") {
                section = .complaints
                lastKey = nil
                continue
            }

            if normalizedSectionHeading.hasPrefix("action item")
                || normalizedSectionHeading.hasPrefix("action plan")
                || normalizedSectionHeading.hasPrefix("progress")
                || normalizedSectionHeading == "update"
                || normalizedSectionHeading == "update :"
                || normalizedSectionHeading == "update:" {
                section = .actionItems
                lastKey = nil
                continue
            }

            if trimmed.lowercased().hasPrefix("interface") && trimmed.lowercased().contains("description") {
                section = .diagnostics
                lastKey = nil
                continue
            }

            if trimmed.lowercased().hasPrefix("port") && trimmed.lowercased().contains("operate") {
                section = .diagnostics
                lastKey = nil
                continue
            }

            // Standalone date line (e.g. "09-12-2026;" or "9/12/2026") switches into action/timeline mode
            if section != .complaints, let dmy = parseDateOnlyLine(trimmed) {
                section = .actionItems
                lastKey = nil
                currentLogDate = dmy
                continue
            }

            switch section {
            case .header:
                // Check recognized key : value pairs
                if let (canonicalKey, value) = parseKeyValueLine(trimmed) {
                    seenKeyValue = true
                    lastKey = canonicalKey
                    if !value.isEmpty {
                        fields[canonicalKey] = value
                    } else if fields[canonicalKey] == nil {
                        fields[canonicalKey] = ""
                    }
                    continue
                }

                // Multi-line PORT / PON continuation (e.g. Sample 2 "> JK-TNA-34-LT1-MSPN" / "GTGH 1 PON 12")
                if lastKey == "port_pon" {
                    portPonExtraLines.append(trimmed)
                    continue
                }

                // [TSHOOT] header lines between [TSHOOT] and Dear.../key-value
                if kind == .tshoot && idx > 0 && !seenKeyValue {
                    let lower = trimmed.lowercased()
                    if lower.hasPrefix("dear ") || lower.hasPrefix("mohon ") {
                        continue
                    }
                    if let ticketMatch = extractFirstTicket(in: trimmed) {
                        if tshootTicket == nil { tshootTicket = ticketMatch }
                    } else if tshootArea == nil && trimmed.count <= 40 && !trimmed.contains(":") {
                        tshootArea = trimmed
                    }
                }

            case .complaints:
                let cleanedComplaint = trimmed
                    .components(separatedBy: "\t")
                    .map { $0.trimmingCharacters(in: .whitespaces) }
                    .filter { !$0.isEmpty }
                    .joined(separator: " • ")
                if !cleanedComplaint.isEmpty {
                    complaints.append(cleanedComplaint)
                }

            case .diagnostics:
                let lower = trimmed.lowercased()
                if lower.contains("down(") || (lower.contains("enable") && lower.contains(" down")) {
                    detectedPortStatus = "DOWN"
                } else if lower.contains("up(") && detectedPortStatus == nil {
                    detectedPortStatus = "UP"
                }

            case .actionItems:
                if let (hour, minute, second, message) = parseTimelineEntry(trimmed) {
                    let displayTime = String(format: "%02d:%02d", hour, minute)
                    let entryText = message.isEmpty ? displayTime : "\(displayTime) — \(message)"
                    actionItems.append(entryText)

                    let dateParts = currentLogDate
                        ?? extractDatePartsFromTicket(tshootTicket ?? fields["ticket"] ?? block)
                        ?? datePartsInJakarta(from: fallbackNow)

                    if let builtDate = makeJakartaDate(
                        year: dateParts.year,
                        month: dateParts.month,
                        day: dateParts.day,
                        hour: hour,
                        minute: minute,
                        second: second
                    ) {
                        if let currentEarliest = earliestLogDate {
                            if builtDate < currentEarliest {
                                earliestLogDate = builtDate
                            }
                        } else {
                            earliestLogDate = builtDate
                        }
                    }
                } else if !trimmed.allSatisfy({ $0 == "-" || $0 == "=" }) {
                    actionItems.append(trimmed)
                }
            }
        }

        // MARK: - Assemble Normalized Fields

        // Ticket & Secondary Ticket
        let rawTicketField = fields["ticket"] ?? ""
        let (primaryTicket, secondaryTicket) = parseTickets(
            ticketField: rawTicketField,
            tshootTicket: tshootTicket,
            fullBlock: block
        )

        // Title
        let titleCandidate = firstNonEmptyString([
            fields["description"],
            fields["nama"],
            headerTitle,
            primaryTicket != "-" ? primaryTicket : nil,
            headerLine
        ]) ?? "Incident Tanpa Judul"

        // Device
        let device = firstNonEmptyString([
            fields["device"],
            fields["olt"]
        ]) ?? "-"

        // PORT / PON (combining multi-line > OLT details from Sample 2)
        let portPon = buildPortPon(base: fields["port_pon"], extraLines: portPonExtraLines)

        // CRT
        let crt = firstNonEmptyString([
            fields["crt"],
            extractFirstMatchString(crtRegex, in: block)
        ]) ?? ""

        // Location / Area
        let location = firstNonEmptyString([
            fields["area"],
            tshootArea,
            extractSiteFromTitle(titleCandidate),
            extractSiteFromDevice(device)
        ]) ?? "-"

        // Impact
        let impact = parseImpact(fields["impact"], complaintsCount: complaints.count, kind: kind)

        // Contact
        let contact = fields["telp"] ?? ""

        // PIC & Tim
        let pic = firstNonEmptyString([
            fields["pic"],
            pickBestMention(from: mentions),
            extractContactName(from: contact)
        ]) ?? "-"

        let tim = firstNonEmptyString([
            fields["tim"]
        ]) ?? "-"

        // Status & Resolution
        var status = firstNonEmptyString([
            fields["status"],
            detectedPortStatus,
            headerStateTag
        ])?.uppercased() ?? "DOWN"
        if status == "OPEN" && detectedPortStatus == "DOWN" {
            status = "DOWN"
        }

        let isResolved = ["CLOSED", "CLOSE", "RESOLVED", "SOLVED", "CLEAR", "UP", "DONE"]
            .contains(status) || headerStateTag == "CLOSED"

        // Open Date/Time resolution (priority: explicit field -> earliest timeline log -> INC ID -> now)
        let (openedAt, openSource) = resolveOpenDate(
            explicitRaw: fields["open_datetime"],
            earliestLogDate: earliestLogDate,
            primaryTicket: primaryTicket,
            fallbackNow: fallbackNow
        )

        // Optional SLA override in text (defaults to 6 hours)
        let slaHours = parseSLAHours(fields["sla"]) ?? Incident.defaultSLAHours

        return Incident(
            kind: kind,
            title: titleCandidate,
            ticket: primaryTicket,
            secondaryTicket: secondaryTicket,
            crt: crt,
            location: location,
            address: fields["alamat"] ?? "",
            device: device,
            portPon: portPon,
            impact: impact,
            pic: pic,
            tim: tim,
            contact: contact,
            openedAt: openedAt,
            openTimeSource: openSource,
            slaHours: slaHours,
            status: status,
            complaints: complaints,
            actionItems: actionItems,
            rawText: block,
            isResolved: isResolved,
            resolvedAt: isResolved ? fallbackNow : nil,
            createdAt: fallbackNow,
            updatedAt: fallbackNow
        )
    }

    // MARK: - Key-Value Matching

    private static func parseKeyValueLine(_ line: String) -> (String, String)? {
        guard let colonIdx = line.firstIndex(of: ":") else { return nil }
        let rawKey = String(line[..<colonIdx])
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
        let collapsedKey = rawKey
            .components(separatedBy: .whitespaces)
            .filter { !$0.isEmpty }
            .joined(separator: " ")

        guard let canonical = mapCanonicalKey(collapsedKey) else { return nil }

        let value = String(line[line.index(after: colonIdx)...])
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return (canonical, value)
    }

    private static func mapCanonicalKey(_ key: String) -> String? {
        switch key {
        case "open date/time", "open date / time", "open date", "open time",
             "start time", "down time", "waktu open", "tanggal open", "open":
            return "open_datetime"
        case "device", "ne", "perangkat":
            return "device"
        case "olt":
            return "olt"
        case "port / pon", "port/pon", "pon", "port", "interface":
            return "port_pon"
        case "description", "deskripsi", "keterangan", "issue", "problem":
            return "description"
        case "impact", "dampak":
            return "impact"
        case "ticket", "tiket", "no ticket", "no tiket", "ticket id", "inc":
            return "ticket"
        case "status":
            return "status"
        case "nama", "customer", "site", "pelanggan":
            return "nama"
        case "alamat", "address":
            return "alamat"
        case "crt", "cid", "circuit id":
            return "crt"
        case "telp", "telepon", "phone", "no telp", "kontak", "contact":
            return "telp"
        case "pic", "handler", "engineer":
            return "pic"
        case "tim", "team", "teknisi":
            return "tim"
        case "area", "lokasi", "location", "region", "wilayah":
            return "area"
        case "sla":
            return "sla"
        default:
            return nil
        }
    }

    // MARK: - Field Helpers

    private static func parseTickets(
        ticketField: String,
        tshootTicket: String?,
        fullBlock: String
    ) -> (String, String) {
        var candidates: [String] = []

        if !ticketField.isEmpty {
            let parts = ticketField
                .components(separatedBy: "/")
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { !$0.isEmpty && $0 != "-" && $0 != "–" }
            candidates.append(contentsOf: parts)
        }

        if let t = tshootTicket, !candidates.contains(where: { $0.caseInsensitiveCompare(t) == .orderedSame }) {
            candidates.insert(t, at: 0)
        }

        if candidates.isEmpty {
            if let inc = extractFirstMatchString(incTicketRegex, in: fullBlock) {
                candidates.append(inc)
            }
            if let t = extractFirstMatchString(tTicketRegex, in: fullBlock),
               !candidates.contains(where: { $0.caseInsensitiveCompare(t) == .orderedSame }) {
                candidates.append(t)
            }
        }

        let primary = candidates.first ?? "-"
        let secondary = candidates.count > 1 ? candidates.dropFirst().joined(separator: " / ") : ""
        return (primary, secondary)
    }

    private static func buildPortPon(base: String?, extraLines: [String]) -> String {
        let cleanedBase = (base ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !extraLines.isEmpty else {
            return cleanedBase.isEmpty ? "-" : cleanedBase
        }

        var grouped: [String] = []
        var i = 0
        while i < extraLines.count {
            let line = extraLines[i]
            if line.hasPrefix(">") {
                let devicePart = line.dropFirst().trimmingCharacters(in: .whitespaces)
                if i + 1 < extraLines.count && !extraLines[i + 1].hasPrefix(">") {
                    grouped.append("\(devicePart) (\(extraLines[i + 1]))")
                    i += 2
                } else {
                    grouped.append(devicePart)
                    i += 1
                }
            } else {
                grouped.append(line)
                i += 1
            }
        }

        let joined = grouped.joined(separator: " • ")
        if cleanedBase.isEmpty || cleanedBase == "-" || cleanedBase == "–" {
            return joined
        }
        return "\(cleanedBase) • \(joined)"
    }

    private static func parseImpact(_ raw: String?, complaintsCount: Int, kind: IncidentKind) -> Int {
        if let raw = raw, let match = firstMatch(impactNumberRegex, in: raw),
           let numStr = captureGroup(1, from: match, in: raw),
           let num = Int(numStr) {
            return num
        }
        if complaintsCount > 0 {
            return complaintsCount
        }
        return kind == .tshoot ? 1 : 0
    }

    private static func parseSLAHours(_ raw: String?) -> Double? {
        guard let raw = raw, let match = firstMatch(impactNumberRegex, in: raw),
              let numStr = captureGroup(1, from: match, in: raw),
              let hours = Double(numStr), hours > 0, hours <= 168 else {
            return nil
        }
        return hours
    }

    private static func extractSiteFromTitle(_ title: String) -> String? {
        guard let match = firstMatch(fishboneSiteRegex, in: title),
              let rawSite = captureGroup(1, from: match, in: title) else {
            return nil
        }
        let cleaned = rawSite.trimmingCharacters(in: .whitespacesAndNewlines)
        return cleaned.isEmpty ? nil : cleaned
    }

    private static func extractSiteFromDevice(_ device: String) -> String? {
        guard device != "-" else { return nil }
        let parts = device.components(separatedBy: "-").filter { !$0.isEmpty }
        return parts.last
    }

    private static func extractMentions(in text: String) -> [String] {
        let ns = text as NSString
        let range = NSRange(location: 0, length: ns.length)
        return mentionRegex.matches(in: text, options: [], range: range).compactMap { match in
            guard let captured = captureGroup(1, from: match, in: text) else { return nil }
            let trimmed = captured.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? nil : trimmed
        }
    }

    private static func pickBestMention(from mentions: [String]) -> String? {
        guard !mentions.isEmpty else { return nil }
        // Prefer named FS / Dispatcher / FOP PICs over generic CC/NOC mentions
        if let preferred = mentions.last(where: { m in
            let lower = m.lowercased()
            return lower.hasPrefix("fs ")
                || lower.contains("dispatcher")
                || lower.contains("fop")
        }) {
            return preferred
        }
        return mentions.last
    }

    private static func extractContactName(from contact: String) -> String? {
        guard !contact.isEmpty else { return nil }
        // Remove leading phone digits, spaces, +, -, ()
        let tokens = contact.components(separatedBy: .whitespaces).filter { !$0.isEmpty }
        let nameTokens = tokens.drop(while: { token in
            token.allSatisfy { $0.isNumber || $0 == "+" || $0 == "-" || $0 == "(" || $0 == ")" }
        })
        let name = nameTokens.joined(separator: " ").trimmingCharacters(in: .whitespaces)
        return name.isEmpty ? nil : name
    }

    private static func extractFirstTicket(in text: String) -> String? {
        if let inc = extractFirstMatchString(incTicketRegex, in: text) {
            return inc
        }
        if let t = extractFirstMatchString(tTicketRegex, in: text) {
            return t
        }
        return nil
    }

    // MARK: - Date / Time Resolution

    private static func resolveOpenDate(
        explicitRaw: String?,
        earliestLogDate: Date?,
        primaryTicket: String,
        fallbackNow: Date
    ) -> (Date, OpenTimeSource) {
        if let raw = explicitRaw, let parsed = parseExplicitDateTime(raw) {
            return (parsed, .explicitField)
        }
        if let logDate = earliestLogDate {
            return (logDate, .logTimestamp)
        }
        if let fromTicket = parseDateTimeFromINCTicket(primaryTicket) {
            return (fromTicket, .ticketId)
        }
        return (fallbackNow, .pasteTime)
    }

    private static func parseExplicitDateTime(_ raw: String) -> Date? {
        if let match = firstMatch(isoDateTimeRegex, in: raw),
           let y = intGroup(1, match, raw),
           let m = intGroup(2, match, raw),
           let d = intGroup(3, match, raw),
           let hh = intGroup(4, match, raw),
           let mm = intGroup(5, match, raw) {
            let ss = intGroup(6, match, raw) ?? 0
            return makeJakartaDate(year: y, month: m, day: d, hour: hh, minute: mm, second: ss)
        }
        if let match = firstMatch(dmyDateTimeRegex, in: raw),
           let d = intGroup(1, match, raw),
           let m = intGroup(2, match, raw),
           let y = intGroup(3, match, raw),
           let hh = intGroup(4, match, raw),
           let mm = intGroup(5, match, raw) {
            let ss = intGroup(6, match, raw) ?? 0
            return makeJakartaDate(year: y, month: m, day: d, hour: hh, minute: mm, second: ss)
        }
        return nil
    }

    private static func parseDateOnlyLine(_ line: String) -> (year: Int, month: Int, day: Int)? {
        if let match = firstMatch(dmyDateOnlyLineRegex, in: line),
           let d = intGroup(1, match, line),
           let m = intGroup(2, match, line),
           let y = intGroup(3, match, line),
           (1...31).contains(d), (1...12).contains(m) {
            return (y, m, d)
        }
        if let match = firstMatch(isoDateOnlyLineRegex, in: line),
           let y = intGroup(1, match, line),
           let m = intGroup(2, match, line),
           let d = intGroup(3, match, line),
           (1...31).contains(d), (1...12).contains(m) {
            return (y, m, d)
        }
        return nil
    }

    private static func parseTimelineEntry(_ line: String) -> (Int, Int, Int, String)? {
        guard let match = firstMatch(timelineEntryRegex, in: line),
              let hh = intGroup(1, match, line),
              let mm = intGroup(2, match, line),
              (0...23).contains(hh), (0...59).contains(mm) else {
            return nil
        }
        let ss = intGroup(3, match, line) ?? 0
        guard (0...59).contains(ss) else { return nil }
        let message = (captureGroup(4, from: match, in: line) ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return (hh, mm, ss, message)
    }

    private static func parseDateTimeFromINCTicket(_ ticket: String) -> Date? {
        guard let match = firstMatch(incTimestampRegex, in: ticket),
              let dd = intGroup(1, match, ticket),
              let mm = intGroup(2, match, ticket),
              let yy = intGroup(3, match, ticket),
              let hh = intGroup(4, match, ticket),
              let min = intGroup(5, match, ticket),
              let ss = intGroup(6, match, ticket),
              (1...31).contains(dd), (1...12).contains(mm),
              (0...23).contains(hh), (0...59).contains(min), (0...59).contains(ss) else {
            return nil
        }
        return makeJakartaDate(year: 2000 + yy, month: mm, day: dd, hour: hh, minute: min, second: ss)
    }

    private static func extractDatePartsFromTicket(_ text: String) -> (year: Int, month: Int, day: Int)? {
        if let t = extractFirstMatchString(tTicketRegex, in: text),
           let match = firstMatch(tTicketDateRegex, in: t),
           let dd = intGroup(1, match, t),
           let mm = intGroup(2, match, t),
           let yy = intGroup(3, match, t),
           (1...31).contains(dd), (1...12).contains(mm) {
            return (2000 + yy, mm, dd)
        }
        return nil
    }

    private static func datePartsInJakarta(from date: Date) -> (year: Int, month: Int, day: Int) {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = SLAFormatters.jakartaTimeZone
        let comps = cal.dateComponents([.year, .month, .day], from: date)
        return (comps.year ?? 2026, comps.month ?? 1, comps.day ?? 1)
    }

    private static func makeJakartaDate(
        year: Int,
        month: Int,
        day: Int,
        hour: Int,
        minute: Int,
        second: Int
    ) -> Date? {
        guard (1...12).contains(month),
              (1...31).contains(day),
              (0...23).contains(hour),
              (0...59).contains(minute),
              (0...59).contains(second) else {
            return nil
        }
        var comps = DateComponents()
        comps.calendar = Calendar(identifier: .gregorian)
        comps.timeZone = SLAFormatters.jakartaTimeZone
        comps.year = year
        comps.month = month
        comps.day = day
        comps.hour = hour
        comps.minute = minute
        comps.second = second
        return comps.date
    }

    // MARK: - Regex Utilities

    private static func firstMatch(_ regex: NSRegularExpression, in text: String) -> NSTextCheckingResult? {
        let range = NSRange(location: 0, length: (text as NSString).length)
        return regex.firstMatch(in: text, options: [], range: range)
    }

    private static func extractFirstMatchString(_ regex: NSRegularExpression, in text: String) -> String? {
        guard let match = firstMatch(regex, in: text), match.range.location != NSNotFound else {
            return nil
        }
        return (text as NSString).substring(with: match.range)
    }

    private static func captureGroup(_ index: Int, from match: NSTextCheckingResult, in text: String) -> String? {
        guard index < match.numberOfRanges else { return nil }
        let range = match.range(at: index)
        guard range.location != NSNotFound else { return nil }
        return (text as NSString).substring(with: range)
    }

    private static func intGroup(_ index: Int, _ match: NSTextCheckingResult, _ text: String) -> Int? {
        guard let str = captureGroup(index, from: match, in: text) else { return nil }
        return Int(str)
    }

    private static func firstNonEmptyString(_ candidates: [String?]) -> String? {
        for item in candidates {
            if let s = item?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty {
                return s
            }
        }
        return nil
    }
}
