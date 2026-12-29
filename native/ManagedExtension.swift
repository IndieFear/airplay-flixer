import Foundation
import Darwin

/// Only replace an app-owned directory. Chrome always sees a complete file set.
enum ManagedExtension {
    private struct Manifest: Decodable {
        let version: String
        let key: String
    }

    private static func manifest(_ directory: URL) throws -> Manifest {
        let data = try Data(contentsOf: directory.appendingPathComponent("manifest.json"))
        return try JSONDecoder().decode(Manifest.self, from: data)
    }

    static func install(from source: URL, into destination: URL, version: String) throws {
        let fm = FileManager.default
        let incoming = try manifest(source)
        guard incoming.version == version, !incoming.key.isEmpty else { throw CocoaError(.fileReadCorruptFile) }
        let exists = fm.fileExists(atPath: destination.path)
        if exists {
            let attributes = try fm.attributesOfItem(atPath: destination.path)
            let marker = destination.appendingPathComponent("managed.json")
            guard attributes[.type] as? FileAttributeType == .typeDirectory,
                  try JSONDecoder().decode(Bool.self, from: Data(contentsOf: marker)) else {
                throw CocoaError(.fileWriteFileExists)
            }
            let previous = try manifest(destination)
            guard previous.key == incoming.key else { throw CocoaError(.fileWriteFileExists) }
            if previous.version.compare(version, options: .numeric) != .orderedAscending { return }
        }

        let staging = destination.deletingLastPathComponent().appendingPathComponent(".extension-" + UUID().uuidString)
        defer { try? fm.removeItem(at: staging) }
        try fm.copyItem(at: source, to: staging)
        try Data("true".utf8).write(to: staging.appendingPathComponent("managed.json"), options: .atomic)
        if exists {
            guard renamex_np(staging.path, destination.path, UInt32(RENAME_SWAP)) == 0 else {
                throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
            }
        } else {
            try fm.moveItem(at: staging, to: destination)
        }
    }
}
