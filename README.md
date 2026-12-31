# Marfa for Raycast

Capture to your own Marfa, and browse everything your apps keep there, from Raycast.

## Install

This extension isn't in the Raycast Store yet. Marfa changes often, and the extension changes with it. Once Marfa reaches version 0.1 and is stable, the extension will be submitted to the store. Until then, install it from source.

You need Raycast on a Mac, [Node.js](https://nodejs.org) 26 or later, and Git.

1. Clone the repository, and open it:

   ```sh
   git clone https://github.com/withmarfa/marfa-raycast-extension.git
   cd marfa-raycast-extension
   ```

2. Install the dependencies, and build the extension in development mode:

   ```sh
   npm install && npm run dev
   ```

3. Wait for the build message. The Marfa commands now appear in Raycast.
4. Press <kbd>Ctrl</kbd>+<kbd>C</kbd> to stop development mode. The extension stays installed.

To update, run `git pull` and `npm install`, then repeat steps 2 to 4.

Then follow [Set up](#set-up) to connect the extension to a Marfa server.

## What is Marfa?

Marfa is **a data layer that you run yourself**.

- **One place for your data.** Your notes, tasks, bookmarks, files, and anything else you choose to store live in one server that you own.
- **Typed items.** Each item has a type, such as a note or a task, and the type says what the item holds.
- **Shared by your apps.** The apps you allow read and write the same items, so **your data stays put when you change apps**.
- **Yours.** The server runs on your own computer, or on one you choose, and your data stays there.

Marfa is early software. Expect breaking changes until version 1.0. To learn more, see the [Marfa docs](https://docs.marfa.so).

## What does this extension do?

Marfa for Raycast is one of those apps. Use it as a client for the Marfa you already run, or as a place for your notes in Raycast, with Marfa behind it.

- **Capture** the text you have selected with one hotkey. Create Item opens with the text filled in, so you can add tags and choose where it lands.
- **Create** a note, or an item of any type your server holds, in a form built from that type. Fill from Clipboard turns a copied link into a bookmark, and a copied file or image into a file.
- **Browse and search** your items. Open, edit, tag, archive, reply to, annotate, trash, or delete them.
- **Look up** the types your server holds, and manage its API keys.
- **Ask Raycast AI** to search, list, and capture items. Mention `@marfa`.
- **Glance** at your Marfa from Root Search with two widgets: the items that changed most recently, and how many items you hold.

The extension keeps no copy of your data, so every command needs a server it can reach.

![Browse lists your items, and shows the selected item in full.](media/browse.png)

## Set up

### 1. Get a Marfa server

The extension needs Marfa 0.0.184 or later.

Skip the rest of this step if you already run Marfa.

On an Apple silicon Mac, follow the Marfa installation instructions to get the CLI and server. [Install Marfa](https://github.com/withmarfa/marfa#try-it-locally).

Start a local server:

```sh
marfa server install --access local
```

Open the link that the command prints, and choose an email and password. That makes you the owner of your server. To run Marfa somewhere else, see [Run Marfa on Railway or a server](https://docs.marfa.so/run/run-on-a-server).

### 2. Make a key for Raycast

A key tells Marfa what an app may do.

For the local install above, run this command as the account that runs Marfa. Omit `--permission items.purge` if you want to keep permanent deletion off.

```sh
marfa --socket "$HOME/marfa-server/data/control/marfa.sock" keys create \
  --label Raycast --source raycast \
  --type-permission '*=write' --metadata-permission '*=write' --edge-permission '*=write' \
  --permission items.purge
```

Copy the key from the first line of output. Marfa shows it once. To mint the key remotely, use the same `keys create` command with a CLI credential for that server that holds `keys.mint` and can grant the requested access.

### 3. Connect Raycast

1. Open any Marfa command in Raycast.
2. Enter the **Server URL**. If you installed Marfa on this Mac with the steps above, it is `http://localhost:8600`, unless the install printed another port.
3. Paste the key as the **API Key**, or leave **API Key** empty. An empty key signs in through your browser. Marfa asks you to approve Raycast, then keeps that sign-in.

## Commands

| Command       | What it does                                                                                                                       |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Create Item   | Create a note, or an item of any type your server holds, in a form built from the type. It starts from the text you have selected. |
| Browse        | Search your items. Open, edit, tag, archive, reply to, annotate, trash, or delete them.                                            |
| Type Registry | See every type your server holds and the fields each one declares.                                                                 |
| Manage Keys   | List, make, change, and revoke API keys. Needs a key or a sign-in that holds `keys.mint` or `keys.manage`.                         |
| Status        | Check your server, its contract, and your API key or your sign-in.                                                                 |

## Widgets

Widgets sit in a row at the top of Root Search. To add one, open **Manage Widgets** in Raycast and choose it. Raycast refreshes each widget every 15 minutes while it is hidden.

| Widget         | What it shows                                                                                                                                                        |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inbox          | The 12 items that changed most recently, with their type and when they changed. Open Browse, open a bookmark's link, or copy a title. Create Item starts a new item. |
| Instance Stats | How many items are active, archived, and in the Trash, how many types hold items, and the most used tag. Open Browse from any number.                                |

Widgets read with an **API Key**. A widget cannot open your browser to sign in, so with **API Key** empty it asks you to set one. A key that can read your types is enough. When the server cannot be reached or refuses the key, the widget says so and opens the extension preferences.

## Preferences

| Preference           | Required | Description                                                                             |
| -------------------- | -------- | --------------------------------------------------------------------------------------- |
| Server URL           | Yes      | Where your Marfa server answers.                                                        |
| API Key              | No       | A key you made for Raycast. Leave it empty to sign in instead. Widgets need a key.      |
| Default Capture Type | No       | The type that Create Item starts on. The default is `core.note`.                        |
| Default Tier         | No       | Where captures land: the library keeps what you chose to keep, the feed holds the rest. |
| Selected Text        | No       | Create Item starts from the selected text when there is some. On by default.            |
| Default Tags         | No       | Tags that every capture starts with, separated by commas.                               |

## FAQ

### Do I have to run Marfa myself?

Yes. Marfa isn't a hosted service. You run the server on your own computer, on a home server, or on a host such as Railway. See [Run Marfa on Railway or a server](https://docs.marfa.so/run/run-on-a-server).

### Where is my data?

On the machine that runs your Marfa server. The extension keeps no copy.

### Can I use the extension away from home?

Yes, if your Mac can reach the server. Marfa can be reached over your home network, over a private network such as Tailscale, or through a Cloudflare Tunnel. The Server URL is whatever address your Mac uses to reach it.

### Can Marfa run on the same Mac as Raycast?

Yes. This is the simplest setup, and the one in [Set up](#set-up). The Server URL is then `http://localhost:8600`.

### Does it work offline?

Yes, when Marfa runs on the same Mac, because the extension only talks to your server. When the server is on another machine, a command fails while your Mac cannot reach it. Status shows what is wrong.

### What can the key do?

Only what you gave it. The extension tells you which permission is missing when Marfa refuses something. To delete items for good, the key needs `items.purge`. To change the key, use `marfa keys update` or the extension's Manage Keys command with a credential that can manage it.

### What happens to a key I make while signed in?

When your sign-in holds `keys.manage`, the key is yours and keeps working after you disconnect Raycast. Without `keys.manage`, the key belongs to the sign-in: Marfa revokes it if you reduce Raycast's access below what the key holds, and you can revoke it when you disconnect Raycast. The form says so when this applies.

### Which types can I capture?

Any type your server holds. The form is built from the type, so a type you add later gets a form with no change to the extension. See Type Registry for the types and fields.

### Is it safe to try?

Marfa is early software, so keep a backup of anything that matters. See [Back up and restore](https://docs.marfa.so/run/back-up-and-restore).

## License

MIT. See [LICENSE](LICENSE). To work on the extension, see [AGENTS.md](AGENTS.md).
