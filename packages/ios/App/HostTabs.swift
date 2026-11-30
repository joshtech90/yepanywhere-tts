import Foundation

struct HostTab: Identifiable, Codable {
  var id = UUID().uuidString
  let profileID: String
  var path: String
  var selected = Date()

  static func isFileViewerRoute(_ value: String) -> Bool {
    let path = value.prefix { $0 != "?" && $0 != "#" }
    let parts = path.split(separator: "/").suffix(3)
    return parts.count == 3 && parts.first == "projects" && parts.last == "file"
  }

  static func savedPath(_ value: String) -> String {
    let path = String(value.prefix { $0 != "?" && $0 != "#" })
    // Repair older saved file routes, which have lost their required query.
    if isFileViewerRoute(path) { return "/projects" }
    guard path.hasPrefix("/"), !path.hasPrefix("//"), !path.contains("\\"),
      !path.hasPrefix("/login"), !path.hasPrefix("/open"), path.utf8.count <= 4096,
      !path.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains)
    else { return "/projects" }
    return path
  }
}

extension HostCatalog {
  func lastTab(_ profile: String) -> HostTab? {
    tabs?.filter { $0.profileID == profile }.max { $0.selected < $1.selected }
  }
}
