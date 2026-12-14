# PartShelf

A local electronics inventory for the workbench. Find a sensor by its part number, check which drawer it's in, and record what you used without leaving the parts grid.

![PartShelf in light mode with example components](docs/library.png)

The screenshot uses fictional inventory. Your library starts empty. Ten illustrated templates help you add common components. The illustrations are category placeholders, not wiring diagrams.

## Run on Windows

1. Install Python 3.12 with the `python` command available on PATH.
2. Download and unpack the repository, or clone it with Git.
3. Double-click **Start.bat**. On the first run it creates a virtual environment and installs the dependencies. That step needs internet access.
4. Keep the console window open while working. The browser opens at [127.0.0.1:8765](http://127.0.0.1:8765/). Press Ctrl+C in the console to stop the server.

After installation the app runs offline. There are no accounts, hosted services or remote assets.

## Run from a terminal

From the repository folder on macOS or Linux, with Python 3.12 installed, run

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python app.py --open
```

On Windows use `.venv\Scripts\python.exe` after creating the virtual environment. Pass `--port 9000` to choose another port.

## Use the library

- Select a template or **Add component**. Only a name is required. Type your own categories and locations or choose existing ones.
- Add a photo with the file picker, drag and drop, or paste it into the editor. Choose a cover, open photos at full size and attach PDF datasheets. Supported images are JPEG, PNG and WebP up to 50 megapixels. Each file can be up to 25 MB. Save large batches in separate edits under 110 MB each.
- Store specifications, notes, project names, purchase details, links and code snippets with the part.
- Switch between grid and table views. Press `/` to search. Filter by location and stock or sort by name, location or quantity.
- Use **+** and **−** to adjust stock. Open a part to inspect its history. The shopping list includes every component at or below its minimum.
- Use **Dark mode** in the sidebar. On small screens the menu button opens the sidebar.

## Access from a phone

The default server listens on this computer only. To use a phone, stop it and run **Start-LAN.bat** or add `--lan` on the command line. Connect the phone to the same trusted private network and open the computer address printed in the console. Local firewall rules may affect connectivity.

**There is no sign-in or encryption.** Anyone who can reach the LAN server can read, change, back up and replace the entire library. Keep it off public networks and do not forward its port. Stop it and restart normally to return to local-only mode. Run one server per data folder. Refresh after making changes on another device.

## Data and backups

Open **Backups** to see your data folder. A fresh installation uses `PartShelf` inside your home directory. Set `PARTSHELF_DATA` to override it, or put a path in an untracked `local-data.txt` alongside `app.py`. Relative paths in that file are resolved from the app folder.

- `partshelf.db` holds component records, attachment metadata and stock history.
- `files/` holds originals by content hash and generated previews. Identical originals share storage.
- `backups/` holds ZIP snapshots. **Create backup** saves a copy there. Click its name to download a copy to another drive. Keep backups private.

To restore, select a PartShelf ZIP in **Backups** and confirm. Restore replaces the whole inventory and makes a separate safety snapshot first. Each ZIP includes a JSON catalog and original files. Thumbnails are rebuilt. ZIP restore supports archives up to 2 GB with a catalog up to 64 MB. For larger libraries, stop the app and copy the complete data folder to another drive.

## Development

PartShelf uses Python, Flask, Waitress, SQLite, Pillow and plain browser JavaScript. The interface uses a local subset of the Atelier design system. No frontend build is required.

Run the tests from the project root using the virtual environment.

```sh
python -m unittest discover -s tests -v
```

Tests use temporary libraries. They cover validation, concurrent edits, shared photos, stock history, backup recovery and protection against incomplete archives.
