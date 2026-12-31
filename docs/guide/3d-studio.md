# 3D Studio

Open 3D models in Nimbus, and let your bots work in Blender, Unreal Engine and WanGP on your own PC. [ArtCraft's apps](#artcraft-apps) work the same way. Everything is under **3D Studio** in the side menu.

## Look at a 3D model

**In a chat**, a model shows as a live 3D view right in the message. It turns slowly until you grab it. Models a bot finishes in Blender or another 3D app appear under its reply by themselves. You can also ask: “show me the mug in 3D”.

- **Drag** to turn it. **Click** it first to zoom with the scroll wheel; until then the wheel scrolls the chat.
- Pick a lighting set-up, and move the **Light** slider to send the light around the model.
- Up to three views run at once (one on a phone). Older ones go back to a picture: press **View in 3D** to start one again. Very big files also wait for a click.

For the full viewer, press **Open**, or click any **GLB, glTF, OBJ, STL, PLY or FBX** file in Files.

- **Drag** to turn, **scroll** to zoom, **right-drag** to move. The arrow keys and + / − work too.
- Switch between textured, clay, wireframe, normals and a UV checker, and between five lighting set-ups.
- **Scale** shows a 1.8 m person and a 1 m grid beside the model.
- **Compare** puts two versions of a file side by side and turns them together.
- **Angle** shows the model exactly from the front, right, back, left, top, bottom or a corner, and stops the spin.
- **Auto-spin** lets the model turn slowly by itself. Dragging it stops the spin.
- **Mark a spot**: click a spot on the model and say what to change there. The spot, a picture and your words go into your message to the bot, so it knows which part you mean.
- **4 angles** adds pictures from four fixed angles to your message.

`.blend` and USD files need Blender on your PC: open one and press **Convert with Blender on my PC**. Blender runs hidden, with the file's own scripts turned off. A `.gltf` that keeps its geometry in a separate `.bin` file has to be exported as one `.glb`.

## Connect the apps on your PC

You need the Nimbus app for Windows, linked under **Settings → Your PC**.

1. On the PC, open Nimbus and go to **3D Studio → Settings**. It looks for your 3D tools and shows which are installed.
2. Press **Install** next to one that's missing. Nimbus shows what it will run and asks first. Tools without a Windows package open their download page.
3. Turn on **Bots may use it** for each app. Blender, Unreal and WanGP are filled in for you. For the others, press **Connection…** and enter the address or start command from that app's MCP server.
4. In Nimbus, open **3D Studio → PC and apps** and press **Add a bot** on each app.

| App | What to set up once |
|---|---|
| **Blender** | Install [uv](https://docs.astral.sh/uv/) and the MCP for Blender add-on. In Blender press N, open its tab and start the server. |
| **Unreal Engine 5.8+** | Turn on the **Unreal MCP** and **All Toolsets** plugins. In **Editor Preferences → Model Context Protocol**, turn on **Auto Start Server**. Epic calls this experimental. |
| **WanGP** | Nothing, if Nimbus starts it. To use a WanGP you open yourself, turn on **Configuration → Agents → Enable MCP with Web UI** with the MCP Server Port set to **7866**, then restart it. |
| **Houdini, Unity, Godot, Maya, Substance 3D Painter** | Install an MCP server for the app and enter its address or start command. |

Only bots that run on Claude can use the apps.

## ArtCraft apps

[ArtCraft](https://getartcraft.com/) makes free, open-source apps for pictures, video, sound, documents and drawings. Bots can use 20 of them:

| For | Apps |
|---|---|
| Pictures and design | PhotoCraft, LightCraft, VectorCraft, DesignCraft, FigCraft, StencilCraft |
| Materials and textures | TextureCraft, MaterialCraft |
| Video and animation | FilmCraft, EffectCraft, AniCraft |
| Sound | SoundCraft, LoopCraft |
| Documents and drawings | WordCraft, GridCraft, DeckCraft, PdfCraft, CADCraft |
| Other | BoxCraft (looks at virtual machines), Craft Anything (studies how a program works) |

1. Install the apps you want on the PC.
2. In the Nimbus app there, open **3D Studio → Settings → ArtCraft apps**, press **Look again** and turn on **Bots may use it**.
3. Choose the **Folder for bots**. It is `Documents\Nimbus\ArtCraft` unless you change it.
4. In Nimbus, open **3D Studio → PC and apps** and press **Add a bot** on each app.

- **No window:** the bot works in the background, so you don't see its edits in an app you have open. Open the saved file to see them. Unsaved work is gone when the bot's reply ends.
- **One folder:** bots open, save and export in that folder only, and can change every file in it. Put copies there, not originals. FilmCraft, GridCraft, LightCraft, StencilCraft and Craft Anything have no such limit of their own, so Nimbus checks each call for paths outside the folder. That check can't follow a shortcut or link inside the folder.
- **Always asks:** printing, publishing, installing, plug-ins, app settings, signing or redacting a PDF, and anything that can't be undone. Edits you can undo go ahead.
- **Portable copies** aren't found by themselves. Press **Connection…** and enter the full path of the app's `-cli.exe` file.
- **LoopCraft and BoxCraft** can't be used on Windows yet: their Windows versions don't include the helper that bots connect to.

These apps are early versions and can change. ArtCraft isn't part of Nimbus.

## WanGP

Nimbus starts your WanGP in the background, without its window, when a bot that has it gets a message or a job is due. The first start can take a few minutes. It is stopped after 20 minutes without work, and never while it has jobs. You can change both in **3D Studio → Settings**, and:

- **Models:** load the list to see what you have, and download others. Many are 10 to 60 GB. **Settings** on a model shows its starting values, speed profiles and LoRAs.
- **Your hardware:** Nimbus reads your graphics card, RAM and free disk space. **Use the best settings** sets WanGP up for them, after showing what changes. Choices that strain your PC are marked.
- **Model ratings:** each model is marked as fitting this PC, slower on it, or too much for it. This is an estimate from the size of its files, which Nimbus looks up on Hugging Face when it loads the list. Long videos and large pictures need more memory.
- **WanGP's settings:** memory use, model precision and a few more. The rest are in WanGP's own Configuration page. Options in WanGP's `args.txt` aren't used when Nimbus starts it, unless WanGP Manager installed it.

Nimbus uses [WanGP](https://github.com/deepbeepmeep/WanGP) by deepbeepmeep, a separate program under the WanGP Community License 2.0. It isn't included in Nimbus.

## What needs your approval

- **On the PC:** the first time a bot wants to use an app, you choose Always, 1 hour or No. Only addresses on that PC work, and they can only be changed on that PC.
- **In the chat:** normal work in the app goes ahead without asking, scripts included. If a script does something unusual, such as saving the file or running a console command, choose **Then → always allow “scripts in Unreal Engine”** once, and that bot's scripts in that app stop asking. To undo it, remove `@scripts:unreal` from the bot's **Always allow** list.
- **Always asks:** deleting assets, quitting the app, other programs, the network, opening files directly, and code that hides what it does.

The script check reads the text of a script. It catches the usual ways out, but it is not a sandbox: a script that passes runs inside Blender or Unreal with your PC account's rights. Only give apps to bots you trust.

One bot at a time can change an app; others can still look. Before a bot's first change to Blender in each task, Nimbus saves a copy of the scene. **3D Studio → PC and apps → Blender checkpoints** goes back to one. Unreal has no such checkpoint, so use version control for your project (see below).


## Send to and get from Unreal

Assets can go both ways between Nimbus and the project that is open in Unreal on your PC.

**Set it up once:** on the **Assets** page, press **Get from Unreal**, then **Set up the link**. Your PC asks you first. Nimbus adds one small file to `Documents\UnrealEngine\Python`, which Unreal loads with any project. Restart Unreal afterwards. It needs the **Python Editor Script Plugin**, and the **glTF Exporter** plugin for models and materials (**Edit → Plugins**). It doesn't need Unreal MCP.

- **Send to Unreal:** open a model, texture or image on the Assets page and press **Send to Unreal**. It lands under `/Game/Nimbus` with a proper name such as `SM_OakBarrel`. Loose parts are joined into one mesh, and textures are looked up beside the file. Models with a skeleton, LODs or collision shapes stay as they are.
- **Size:** models arrive at their real size, whatever program made them, and Nimbus tells you the size when it's done. Models with a skeleton are sent as they are.
- **Texture sets** get the right settings (normal maps as normal maps, roughness without sRGB) and a ready material.
- **Get from Unreal:** choose meshes, materials and textures from the open project. What you have selected in Unreal comes first in the list. Models and materials become `.glb` files, textures become images. If you get the same one again, it becomes a new version.
- **Bots** with access to Unreal can do both too.

Nimbus only adds new assets. It doesn't change, replace or delete what is in your project.

**What can't move:** a material made in Blender has to be baked to textures first. A loose `.uasset` only works in the project it was made in. Materials with complex Unreal effects are simplified when you get them.

To remove the link, delete `nimbus_unreal.py` and the line `import nimbus_unreal` in `init_unreal.py`, both in `Documents\UnrealEngine\Python`.

## Make pictures, video and 3D models

**Create** sends jobs to WanGP on your PC. A 3D model is made from one picture of the whole object on a plain background, so make the picture first.

Jobs go in a **queue**: one heavy job at a time, with progress, cancel and a start time. Set **Wait until this much video memory is free** if you play or work on the same graphics card. The queue waits when WanGP is closed and carries on after a restart. You're told when a job is done.

**Hold** keeps a waiting job back until you press **Continue**. **Run next** moves a job to the front. If WanGP is generating something, you choose whether it finishes first. Nimbus can't pause it halfway, so a job you stop starts over from the beginning later. A job running in Blender, Unreal or another app can't be stopped and repeated this way, because that could apply an edit twice.

What you may do with a result depends on the model that made it, so check its licence before you sell something. Some models exclude certain countries.

## Assets

**Assets** in the side menu shows everything your bots and tools have made: 3D models, Blender files, materials, textures, images, videos, sounds and skies. Filter by type, project, bot or tool, or search names, tags and prompts. Click one to turn a 3D model or play a video, change its tags and licence, or download its files.

- **WanGP** results and pictures bots make in chats are saved by themselves, with the prompt, model and seed.
- **Blender** models, materials and textures are saved when the bot marks them as finished. Turn on **Save everything bots make in Blender** at the bottom of the page to save all new ones when a task ends.
- **Other apps:** a bot can save a finished file from your PC. Your PC asks you first, unless you allowed that folder.

| Type | Saved as |
|---|---|
| **Model** | `.glb` to view and use anywhere, and `.blend` to edit |
| **Material** | `.blend`, and a preview ball as `.glb` |
| **Texture** | PNG, JPEG or EXR; maps that belong together are one texture set |

Procedural materials only work fully in Blender. Ask the bot to bake them to textures if another app needs them.

Every bot with a 3D app can find and reuse assets, from any project. Tell it “use asset #12”; the number is in the asset's details. Files travel through `%APPDATA%\Nimbus\assets` on your PC. An older Nimbus app for Windows asks you about that folder first.

Files are also in **Files → 3D Studio**. To keep them in a folder of your own, on another disk or shared with other computers, see [Asset storage](asset-storage.md). **Browse Poly Haven** adds free models, textures and skies (CC0: any use, no credit needed).

## Project rules and checks

A profile holds what your project expects: engine, units, triangle budget, texture and file sizes, naming, pivot, UVs, LODs and collision. Every model that comes in is checked against it, and bots work to it. FBX files open in the viewer but can't be checked automatically; use GLB for that.

## Pipelines

**Pipelines → New pipeline** takes one object through steps you choose. Start from a ready-made order, or start empty:

- **Idea to Unreal:** WanGP makes a picture, you approve it, WanGP makes the 3D model, a bot cleans it up in Blender, a bot imports it into Unreal, and you approve the result.
- **Idea to a finished model:** the same, without Unreal.
- **Modelled in Blender, no AI model:** a bot models it from scratch.

Then change the steps however you like:

- **Reorder, remove or add steps.** A step can use WanGP (picture, 3D model, texture or video), any 3D app, or just a bot with no app.
- **Pick a bot for each step,** such as one for Blender and another for Unreal. Each bot works in its own chat.
- **Write the instructions** and choose what the bot hands in: a model, a picture for the next steps, a screenshot, or nothing.
- **Stop for my OK** makes the pipeline wait for you after that step. Turn it off everywhere to let it run through. Risky scripts still ask.
- **Check it against the project rules** sends a model back up to twice if it doesn't pass. Turn it off to accept any model.
- **Start from a picture or model** you already have, and the steps that would make it are left out.
- **Save these steps for next time** adds your order to the list.

While a pipeline runs you can change the steps that haven't started, skip a step, or go back to an earlier one and ask for a change. You can also add steps to a finished pipeline.

## Version control

Ask a bot for "Git LFS settings for my Unreal project". It has the right file list for Git LFS with locking, and for Perforce, so two people or bots don't edit the same binary file.
