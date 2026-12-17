import Foundation

let basis = URL(string: "https://local.example:3400")!
let ziel = "/cockpit/projects/Projekt_1-X/sessions/12345678-1234-1234-abcd-123456789abc"
let link = basis.absoluteString + ziel
precondition(sitzungspfad(URL(string: link)!, basis: basis) == ziel)
for falsch in ["https://other.example:3400" + ziel, "https://name@local.example:3400" + ziel,
               "https://local.example" + ziel, "http://local.example:3400" + ziel,
               link + "?action=send", link + "#fragment", link + "/", link + "/file",
               link.replacingOccurrences(of: "Projekt_1-X", with: "%2e%2e"),
               link.replacingOccurrences(of: "abcd-", with: "---d-"),
               basis.absoluteString + "/cockpit"] {
    precondition(sitzungspfad(URL(string: falsch)!, basis: basis) == nil)
}
print("ok    Nur Sitzungslinks der eingerichteten Rechner")
