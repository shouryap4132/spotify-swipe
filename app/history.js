// Reads a Spotify data download (.zip or .json files) entirely in the browser.
const SpotifyHistory = (() => {
  // Minimal zip reader: enough for the zips Spotify sends.
  async function unzip(file) {
    const buffer = await file.arrayBuffer();
    const view = new DataView(buffer);
    let end = buffer.byteLength - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error(`${file.name} isn't a readable zip file.`);

    const out = [];
    const text = new TextDecoder();
    let at = view.getUint32(end + 16, true);
    for (let i = view.getUint16(end + 10, true); i > 0; i--) {
      const method = view.getUint16(at + 10, true);
      const size = view.getUint32(at + 20, true);
      const nameLength = view.getUint16(at + 28, true);
      const skip = nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
      const local = view.getUint32(at + 42, true);
      const name = text.decode(new Uint8Array(buffer, at + 46, nameLength)).split("/").pop();
      at += 46 + skip;
      if (!wanted(name)) continue;

      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const bytes = new Uint8Array(buffer, start, size);
      if (method !== 0 && method !== 8) throw new Error(`${file.name} uses a zip format this page can't read. Unzip it first.`);
      const stream = new Blob([bytes]).stream();
      const content = method === 8 ? stream.pipeThrough(new DecompressionStream("deflate-raw")) : stream;
      out.push({ name, text: await new Response(content).text() });
    }
    return out;
  }

  // Only listening history and playlists are opened; the rest of the download is ignored.
  const wanted = (name) => /^(Streaming_?History.*|endsong.*|Playlist\d*)\.json$/i.test(name);

  async function read(files) {
    const found = [];
    for (const file of files) {
      if (/\.zip$/i.test(file.name)) found.push(...(await unzip(file)));
      else if (wanted(file.name)) found.push({ name: file.name, text: await file.text() });
    }
    return found.map(({ name, text }) => {
      try {
        return { name, data: JSON.parse(text) };
      } catch {
        throw new Error(`${name} is damaged or incomplete.`);
      }
    });
  }

  const songKey = (artist, name) => `${artist}|${name}`.toLowerCase();

  // `files` is a list of { name, data }. Keeps only the fields the page uses.
  function parse(files) {
    const extended = [];
    const basic = [];
    const playlists = [];
    for (const { name, data } of files) {
      if (/^Playlist/i.test(name)) {
        playlists.push(...(data.playlists || []));
        continue;
      }
      for (const row of Array.isArray(data) ? data : []) {
        if (row.master_metadata_track_name) {
          extended.push({
            time: Date.parse(row.ts),
            ms: row.ms_played || 0,
            name: row.master_metadata_track_name,
            artist: row.master_metadata_album_artist_name || "",
            album: row.master_metadata_album_album_name || "",
            uri: row.spotify_track_uri,
          });
        } else if (row.trackName) {
          basic.push({
            time: Date.parse(row.endTime.replace(" ", "T") + "Z"),
            ms: row.msPlayed || 0,
            name: row.trackName,
            artist: row.artistName || "",
            album: "",
          });
        }
      }
    }
    // Both downloads cover the last year, so using both would count it twice.
    const plays = (extended.length ? extended : basic).filter((p) => !Number.isNaN(p.time));
    plays.sort((a, b) => a.time - b.time);
    return { plays, playlists, full: extended.length > 0 };
  }

  // A "play" is at least 30 seconds; minutes include everything.
  const COUNTS_AS_PLAY = 30000;

  function rank(plays, keyOf, labelOf) {
    const totals = new Map();
    for (const p of plays) {
      const key = keyOf(p);
      if (!key) continue;
      let row = totals.get(key);
      if (!row) totals.set(key, (row = { key, ...labelOf(p), plays: 0, ms: 0, last: 0 }));
      row.uri ||= p.uri;
      row.ms += p.ms;
      if (p.ms >= COUNTS_AS_PLAY) {
        row.plays++;
        row.last = Math.max(row.last, p.time);
      }
    }
    return [...totals.values()];
  }

  const songs = (plays) =>
    rank(plays, (p) => songKey(p.artist, p.name), (p) => ({ name: p.name, sub: p.artist }));
  const artists = (plays) => rank(plays, (p) => p.artist, (p) => ({ name: p.artist, sub: "" }));
  const albums = (plays) =>
    rank(plays, (p) => p.album && songKey(p.artist, p.album), (p) => ({ name: p.album, sub: p.artist }));

  return { read, parse, songs, artists, albums, songKey };
})();
