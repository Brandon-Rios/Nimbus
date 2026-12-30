# Asset storage

Keep your 3D models, textures, videos and sounds in one normal folder. Nimbus finds and tags them, bots can use them, and any program can open them. Without an asset folder, new assets go on Nimbus's own disk.

Set it up in **Settings → Asset storage**. The page finds out what Nimbus runs on and shows only the steps for that setup.

## Choose the folder

Pick a disk from the list or type a folder. On a server, give assets **their own disk**: if they fill the disk Nimbus is on, Nimbus can stop working.

| Setup | What to do |
|---|---|
| **Only this PC** | Press **Browse…** and choose a folder. That's all. |
| **Windows server** | Choose a folder in the Nimbus app on that PC, then press **Share this folder**. |
| **Linux server** | Mount the disk, for example at `/mnt/assets`, and choose it. |
| **Proxmox container** | Add a mount point under **Resources**, for example `/mnt/assets`, then choose it. |
| **Docker** | Add a volume to the container, then choose its path. |
| **NAS** | Connect the NAS to the server first. For a container, connect it to the host. |

If Nimbus isn't allowed to use the folder, the page shows one command that fixes it.

## Add assets

- Copy files into the folder or the connected drive. Nimbus notices new, changed, renamed and deleted files by itself, usually within a second or two. A file that is still being copied is added once it's complete.
- On a **NAS** or another network disk, Nimbus looks for changes about every 30 seconds instead, because those disks don't report them. **Scan now** looks right away.
- Press **Add a folder** on the Assets page to copy a whole folder from your computer. Add it again to continue after a stop.

The first scan of a large library reads the new files once, so its speed depends on the disk. After that, Nimbus only reads files that changed. A scan never moves, renames or deletes your files.

- **Tags** come from folder and file names. A licence file beside the assets fills in the licence.
- **Models** keep their other formats and their textures together as one asset.
- **Duplicates** are left out of the library, and the files stay.
- **Moved or renamed** files keep their tags. A **missing** file keeps its record until it's back.

## Materials and textures

A **texture** is a picture. A **material** says how a surface looks, and usually uses several textures.

| Shown as | Files |
|---|---|
| **Material** | `.sbsar`, `.sbs`, `.mtlx`, `.mtl`, Unity `.mat`, Godot `.tres`, Unreal material `.uasset`, and `.blend` files named `M_…` |
| **Texture** | PNG, JPEG, TGA, EXR and other maps, such as color, roughness, metallic, normal and height |
| **3D model** | GLB, glTF, USD, FBX, OBJ, 3MF and STL. Materials inside a model stay with the model. STL holds only the shape. |
| **Blender file** | `.blend`: a working file that opens in Blender, not a finished model |

- Maps that belong together, such as `Brick_BaseColor.png` and `Brick_Normal.png`, are shown as one **texture set**. When a bot uses a set in Blender, Nimbus builds a material from it.
- A `.blend` with the same name and folder as a model, such as `Chair.blend` beside `Chair.fbx`, is listed under that model's **Files** as its source.
- **Open in Blender** in a Blender file's details opens it on your linked PC. It opens the file in the shared folder itself, so your PC needs the drive connected, and saving in Blender updates the asset. The first time, your PC asks about the folder: choose **Always allow**.
- `.blend` keeps a Blender material complete. Use GLB or USD to hand a model with its materials to another program.

## Pictures of models

Nimbus can photograph every 3D model in a small studio, with its textures, light and shadow. Press **Install** under **Pictures of models** in **Settings → Asset storage**. The renderer is Blender's own, and downloads about 400 MB. Without it, you see a quick preview instead.

- What you're looking at is rendered first. The rest follows in the background at low priority.
- If a model doesn't carry its textures, Nimbus looks for them near the file by name, and takes missing materials from a `.blend` in the same project. Otherwise the model is plain grey.
- Every model first gets a small picture, in a few seconds. The sharp ones follow in the background. The **Assets** page shows how far it is, and **Pause** stops it.
- When you open a model whose textures are in separate files, Nimbus finds them near the model and adds them to the 3D view after a few seconds. The next time it's instant. Models with animations show without them.
- Unreal `.uasset` files can't be rendered: only Unreal can open them. Open their project in Unreal and use [Get from Unreal](3d-studio.md#send-to-and-get-from-unreal) to have them as normal files with pictures.

## AI tags

Claude looks at the picture of each model, image and texture set, and adds tags and a one-line description. Then search finds a chair by "wooden chair", whatever the file is called.

- It only adds. Tags and descriptions you have stay as they are.
- It uses the smallest Claude model and asks about a dozen assets at a time. It waits while more than 60% of your 5-hour limit or 75% of your weekly limit is used.
- The small pictures and file names go to Claude, like anything you show a bot. With **Local models only** on, your local model does it instead, if it can see pictures.
- Models are tagged once they have a picture. Files without a picture, such as `.uasset` and sounds, keep the tags from their name and folder.
- **Pause** on the **Assets** page turns it off.

## Save Blender work on your PC

Under **Blender on your PC**, type a folder on that PC, such as `E:\Assets`, and press **Save**. Everything bots finish in Blender is then saved there, and Nimbus keeps a copy so you can see it anywhere.

| Kind | Where | Name |
|---|---|---|
| **Model** | `Models\SM_OakBarrel` | `SM_OakBarrel.glb` and `.blend` |
| **Rigged model** | `Models\SK_Knight` | `SK_Knight.glb` and `.blend` |
| **Material** | `Materials\M_OakWood` | `M_OakWood.blend`, and `.glb` as a preview |
| **Texture** | `Textures\T_OakWood_BaseColor` | `T_OakWood_BaseColor.png` |
| **Texture set** | `Textures\T_OakWood` | `T_OakWood_BaseColor.png`, `T_OakWood_Normal.png` and so on |

- Nimbus makes these names itself, whatever the bot calls it. Objects, materials and textures inside the files are named the same way. Your open scene keeps its own names.
- A second one with the same name gets `_02`. A new version replaces the files, and the ones before go to `_Versions`.
- If the folder can't be reached, the work is still saved in Nimbus and the bot tells you.
- Files you add or change in this folder yourself aren't copied to Nimbus. Use **Add a folder** for that.

## Open it from other computers

Tick **I want to open this folder from other computers**.

1. On Linux, run the command the page shows once on the server. It installs Samba if needed, shares only this folder and asks you for a password. The login is `nimbus-files`. On Windows, press **Share this folder**; the login is your Windows account.
2. In the Nimbus app for Windows, choose a letter and press **Connect drive**. On a Mac, Linux or in a browser, use the address the page shows.

Sharing works on your home network and VPN. Never open port 445 to the internet. Anyone with the password can change and delete files; on Linux the page also has a command for a login that can only read.

Two people who save the same `.blend` can overwrite each other's work.

## Deleted files and backups

On a Linux share, deleted files go to a recycle bin on the same disk. So do files you delete for good in Nimbus. Empty it on the Asset storage page. A Windows share has no recycle bin for files deleted from other computers.

**Nimbus's nightly backup leaves the asset folder out.** Back it up yourself, to another disk or computer.

## Move the library

Copy the whole folder to the new place, including the hidden `.nimbus` folder, then choose the new place in **Move or change the folder**.

If the disk isn't connected, Nimbus says so, saves no new assets, and carries on when it's back.
