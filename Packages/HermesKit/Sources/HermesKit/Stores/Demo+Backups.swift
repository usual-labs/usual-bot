#if DEBUG
    import Foundation

    /// The demo's backup: a real `.tar.gz` holding only a made-up SOUL.md, made in memory, so the
    /// file you save opens like Hermes's. Nothing is written but where you choose to save it.
    enum DemoBackupArchive {
        static func make(profile: String, name: String) -> Data {
            let soul = "# \(name)\n\nA made-up Bot from Usual Bot's demo. Restoring this file makes a new one.\n"
            var tar = header(path: "\(profile)/", size: 0, isFolder: true)
            tar += header(path: "\(profile)/SOUL.md", size: soul.utf8.count, isFolder: false)
            tar += Data(soul.utf8)
            tar += Data(count: (512 - soul.utf8.count % 512) % 512)
            tar += Data(count: 1024)
            return gzip(tar)
        }

        /// A ustar header: name, mode, owner, size, time and type, then its checksum.
        static func header(path: String, size: Int, isFolder: Bool) -> Data {
            var block = [UInt8](repeating: 0, count: 512)
            func put(_ text: String, at offset: Int) {
                for (index, byte) in text.utf8.enumerated() { block[offset + index] = byte }
            }
            put(String(path.prefix(99)), at: 0)
            put(isFolder ? "0000755" : "0000644", at: 100)
            put("0000000", at: 108)
            put("0000000", at: 116)
            put(String(format: "%011o", size), at: 124)
            put(String(format: "%011o", 1_765_238_400), at: 136)
            put("        ", at: 148)
            put(isFolder ? "5" : "0", at: 156)
            put("ustar", at: 257)
            put("00", at: 263)
            let sum = block.reduce(0) { $0 + Int($1) }
            put(String(format: "%06o", sum), at: 148)
            block[154] = 0
            block[155] = 0x20
            return Data(block)
        }

        /// Gzip with stored (uncompressed) deflate blocks: valid, and needs no compressor.
        static func gzip(_ data: Data) -> Data {
            var out = Data([0x1f, 0x8b, 0x08, 0, 0, 0, 0, 0, 0, 0xff])
            let bytes = [UInt8](data)
            var start = 0
            repeat {
                let end = min(start + 65_535, bytes.count)
                let length = UInt16(end - start)
                out.append(end == bytes.count ? 1 : 0)
                out.append(contentsOf: littleEndian(length) + littleEndian(~length))
                out.append(contentsOf: bytes[start..<end])
                start = end
            } while start < bytes.count
            out.append(contentsOf: littleEndian(crc32(bytes)) + littleEndian(UInt32(truncatingIfNeeded: bytes.count)))
            return out
        }

        static func crc32(_ bytes: [UInt8]) -> UInt32 {
            var crc: UInt32 = 0xffff_ffff
            for byte in bytes {
                crc ^= UInt32(byte)
                for _ in 0..<8 { crc = crc & 1 == 1 ? (crc >> 1) ^ 0xedb8_8320 : crc >> 1 }
            }
            return ~crc
        }

        private static func littleEndian<T: FixedWidthInteger>(_ value: T) -> [UInt8] {
            withUnsafeBytes(of: value.littleEndian) { Array($0) }
        }
    }
#endif
