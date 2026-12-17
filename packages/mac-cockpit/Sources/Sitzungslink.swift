import Foundation

// Nur gezielt an diese App übergebene Sitzungslinks. Kein systemweiter HTTPS-Handler.
func sitzungspfad(_ url: URL, basis: URL) -> String? {
    let pfad = url.path(percentEncoded: true)
    guard url.absoluteString == basis.absoluteString + pfad,
          pfad.range(of: #"^/cockpit/projects/[A-Za-z0-9_-]+/sessions/[a-fA-F0-9-]{36}$"#,
                     options: .regularExpression) != nil,
          UUID(uuidString: url.lastPathComponent) != nil else { return nil }
    return pfad
}
