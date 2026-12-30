# Playlist Swipe

Swipe through a Spotify playlist: right to keep, left to remove. Runs inside
Spotify desktop as a [Spicetify](https://spicetify.app) custom app.

There are two versions that share the same swipe screen (`app/index.js`): a web
app with Spotify sign-in, and the Spicetify tab described further down.

## Web app

Adds listening stats. There are three ways in:

- **Copy and paste** (`/web/paste.html`, the default, no Premium or sign-in):
  in Spotify desktop open a playlist, click a song, Ctrl+A, Ctrl+C. Press Ctrl+V
  on the page, swipe, then copy the keepers and Ctrl+V them into a playlist in Spotify.

- **Upload your data** (`/web/upload.html`, no Premium or sign-in): play counts,
  minutes, top songs/artists/albums, and swiping with "least played first".
  It can't edit playlists, so it gives you a list to remove yourself. Files stay
  in the browser; only track IDs are sent to Spotify to fetch cover art.
- **Sign in with Spotify** (`/web/`, needs Premium): described below.

```powershell
.\start-web.ps1
```

This opens the upload page. For sign-in, go to <http://127.0.0.1:8888/web/>
(use that address, not `localhost`). Its first screen walks you through creating a Spotify developer
app and pasting its Client ID.

- Spotify requires Premium for the person who owns the developer app.
- Only the owner and up to five people added under User Management can sign in.
- Sign-in lasts up to 180 days, stored in this browser. No client secret is used.
- A song added to a playlist twice is shown once. Removing it removes both
  copies, and "Put them back" restores one.
- Sign-in can't get play counts or minutes listened (upload can). Its card labels come
  from your top 50 songs and last 50 plays, so no label doesn't prove you never play it.

`http://127.0.0.1:8888/web/demo.html` shows it with made-up data.

## Play counts in the Spotify tab

On the playlist picker, choose your Extended streaming history zip. Cards then
show play counts, least played come first, and removals apply to the playlist.
No Premium needed. The counts are saved inside Spotify on this computer.

## Spicetify version: install

```powershell
.\install.ps1
```

Then click the Playlist Swipe icon in Spotify's top bar or sidebar.
Run it again after changing anything in `app/`.

## Use

| Action | Mouse | Key |
| --- | --- | --- |
| Keep | drag right, or Keep | → |
| Mark for removal | drag left, or Remove | ← |
| Undo | Undo | ↓ or Backspace |
| Hear the song | Play | P |

- Songs are only removed after you confirm on the review screen.
- "Put them back" restores removed songs to the end of the playlist, with a new "date added".
- Your progress is saved per playlist, so you can stop and come back.
- Only playlists you can edit are listed. Liked Songs is not included.

## If it disappears

Spotify updates can remove Spicetify's changes. Run `spicetify backup apply`.

## Remove

```powershell
.\uninstall.ps1
```

`preview.html` is a demo with made-up songs, for trying changes in a browser.
