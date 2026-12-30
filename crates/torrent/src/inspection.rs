//! Offline inspection needed by the Web adapter. No session, tracker or peer access.
//! Kept additive: a file-list-only upstream helper is not a replacement for Meta.
use super::*;

pub fn inspect(torrent: &[u8]) -> Result<Meta, TorrentError> {
    if torrent.len() as u64 > MAX_TORRENT_FILE {
        return Err(TorrentError::NotATorrent);
    }
    // Upstream's acceptance checks, the same as for an add: pieces the engine can work with,
    // looked at before it reads them, and names safe for this system.
    check_bytes(torrent)?;
    let parsed = librqbit::torrent_from_bytes(torrent).map_err(|_| TorrentError::NotATorrent)?;
    let info = parsed.info.data.validate().map_err(engine)?;
    Ok(Meta {
        name: info
            .name()
            .map(|n| n.into_owned())
            .unwrap_or_else(|| parsed.info_hash.as_string()),
        info_hash: parsed.info_hash.as_string(),
        files: info
            .iter_file_details()
            .map(|f| FileEntry {
                path: f.filename.to_pathbuf(),
                size: f.len,
                padding: f.attrs().padding,
            })
            .collect(),
        piece_length: info.lengths().default_piece_length(),
        torrent: torrent.to_vec(),
        peers: Vec::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn torrent_naming(name: &str) -> Vec<u8> {
        let mut t = b"d4:infod5:filesld6:lengthi5e4:pathl6:folder".to_vec();
        t.extend(format!("{}:{name}", name.len()).bytes());
        t.extend(b"eee4:name4:test12:piece lengthi16384e6:pieces20:");
        t.extend([0u8; 20]);
        t.extend(b"ee");
        t
    }

    #[test]
    fn held_metadata_is_inspected_without_a_session() {
        let meta = inspect(&torrent_naming("fine.bin")).unwrap();
        assert_eq!(meta.files.len(), 1);
        assert_eq!(meta.files[0].size, 5);
        assert!(meta.files[0].path.ends_with("fine.bin"));
        assert_eq!(meta.info_hash.len(), 40);
        assert!(meta.peers.is_empty());
        assert!(inspect(b"not a torrent").is_err());
        // The engine makes a separator inside one name plain (#2077): it stays in its folder.
        let plain = inspect(&torrent_naming("../escape")).unwrap();
        assert_eq!(
            plain.files[0].path,
            std::path::Path::new("folder").join(".._escape")
        );
        // A `..` is refused: never a path out of the folder.
        let parent = inspect(&torrent_naming(".."));
        assert!(parent.is_err(), "unsafe metadata was accepted: {parent:?}");
        // So are pieces the engine can't work with.
        let mut no_pieces = torrent_naming("fine.bin");
        let at = no_pieces.windows(6).position(|w| w == b"i16384").unwrap();
        no_pieces.splice(at..at + 6, *b"i0");
        assert!(matches!(inspect(&no_pieces), Err(TorrentError::BadPieces)));
    }
}
