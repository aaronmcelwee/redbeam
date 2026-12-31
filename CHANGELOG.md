# Changelog

Releases are Windows installers for x64 and ARM64, published at
https://github.com/testusercar/redbeam/releases, with a portable zip for each.
All are unsigned; SmartScreen will ask once.

## 0.3.197 — 2026-12-30

### Counts

- **Long panels get every cut row they need.** A strip left over at the short end of a long panel could be taken for a drawing error and left out of the order: up to 5" on a 2' x 10' panel, and up to 12" on a 1' x 12' panel. Now only strips under 1" are ignored, on every side. Panels, baffle cassettes and custom pattern tiles all follow this, so counts can go up where such a strip was missed.
- **Angled areas start on a whole panel.** With Grid set to "each area on its own", an area turned on the sheet started partway through a panel and cut a row on both sides. It now starts at its own edge at any angle, so counts there usually go down. Areas square to the sheet count as before.

## 0.3.196 — 2026-12-29

### Markups

- **Text in a short text box is no longer cut off.** In a box about as tall as its text, such as a note placed in a table row, the text sat at the bottom and lost the tails of letters like g and y. The space above the text now shrinks to fit the box, on the sheet and in the saved PDF. Boxes with room for their text look the same as before (#228).

## 0.3.195 — 2026-12-29

### Agents

- **Tracing a baffle or plank field no longer takes in a building grid line beside it.** A grid line running the same way as the baffles, less than one spacing past the last of them, was read as one more baffle. The area ran out to the grid line, and sometimes on to the wall past it. `redbeam_trace_field` now leaves out grid lines drawn as long and short dashes. Plain dashed lines still count, since a soffit edge is drawn that way (#229).

## 0.3.193 — 2026-12-28

### Agents

- **A clean copy keeps the drawing's own text.** Some AutoCAD exports store tags, scales and sheet numbers as comments. `redbeam_save_copy` with `withoutEmbeddedMarkups` took those out along with people's markups, so search and the scale reader could no longer find them in the copy. AutoCAD's own text now stays. Everyone else's markups are still left out (#213).

## 0.3.192 — 2026-12-28

### Agents

- **The scale check says when a sheet is printed out of proportion.** A PDF printed "fit to page" can be stretched one way, so lengths across the sheet and up it need different scales. One set scale is then right only one way, and a baffle layout drifts off the drawn members. `redbeam_verify_scale` now compares the grid dimensions both ways, and when they differ by 0.5% or more it gives both scales and the difference (#211).

## 0.3.190 — 2026-12-26

### Agents

- **An agent can offer to show you a sheet.** Ask an agent to put a sheet in front of you and a notice appears at the top of the drawing with its name, the sheet and a **Go** button. Go turns to that sheet, and opens its PDF first if it is in another tab. The X closes the notice. Your screen does not move until you press Go, and each agent has one offer at a time (`redbeam_show_sheet`, #301).

## 0.3.189 — 2026-12-26

### Agents

- **A grid line no longer cuts a traced area in half.** When a building grid line (long dash, short dash) ran through a column wrap or a room, `redbeam_trace_area` stopped at it and returned the part on one side. Grid lines that run right through are now left out of the trace and counted under `symbolsLeftOut.gridLines`. Plain dashed lines still count as edges, and so does a centre line that stops at the walls. `symbols: false` keeps everything.
- **Lines drawn in short pieces are found.** Some CAD exports draw one line as a row of short pieces. Asked for lines over a length, `redbeam_get_lines` dropped every piece and answered with none. Pieces that touch end to end on one straight line are now measured as one.

## 0.3.188 — 2026-12-25

### Agents

- **Panel-grid ceilings trace room by room.** On a ceiling drawn as a wide panel grid, such as 30 x 51 inch panels at 1/8", `redbeam_trace_field` ran across gypsum borders and walls into the next rooms, or filled the box it was given. It now reads the grid panel by panel and stops where the panels stop. Grids too wide to be read as a hatch at all, such as 2 x 4 ft at 1/4", now trace too. The answer gives the panel size it read.

## 0.3.187 — 2026-12-24

### Agents

- **Wall fins drawn as boxes are counted.** `redbeam_detect_pattern` could not read a row of small closed boxes, such as 75 x 130 mm fins at 150 mm on centre in plan. At 1:100 it skipped their short sides and read the wall lines instead, and at 1:50 it counted both faces of every fin. It now counts each box once and gives the number, the spacing centre to centre and the box size.

## 0.3.186 — 2026-12-23

### Agents

- **Small hatched islands trace one by one.** On a plan with several small hatched ceilings a few feet across, `redbeam_trace_field` either drew one outline round all of them or, with a bridge gap given, returned only the one at the point. The space between the islands was read as the space between the hatch's strokes, and an island hatched at 45 degrees to its sides was taken for a hatched wall and left out. With `all`, each island now comes back as its own field.

## 0.3.185 — 2026-12-22

### Agents

- **Details are found on their own sheets.** `redbeam_edge_details` answered "no detail … title" for many details that are plainly on the sheet. When the "SCALE:" line under a title starts a hair further left than the title, which letters such as F, L and P cause, it was read as the title and the detail was dropped. The details that were found then took in the space of the missing ones, so their boxes ran across the sheet. Each is now found with its own box.
- **Plank ceilings, LINE:Form and AERO:Form count as ours** when a detail names them, as metal panels and PANEL:Form already did.
- **Asking for a scope's areas on the wrong sheet says where they are.** The answer names the pages that hold the scope's areas.

## 0.3.184 — 2026-12-22

### Sheet list

- **Point at a sheet's dots to see what they are.** The dots open out into a small list with each one's scope beside it, including the ones behind a "+2". Markups in no scope say what they are, such as Rectangle or Cloud. It closes when the pointer leaves.

## 0.3.183 — 2026-12-22

### Saving

- **Quantities of a scope with no product are stored again.** A scope with only a type (area, linear or count) and no product showed "could not save …: UNIQUE constraint failed: quantity_results…", and its numbers were not stored with the takeoff. The scope and its markups were saved, and the numbers on screen were right. Since 0.3.177 these scopes report their area, perimeter, length or count twice, once as the measurement and once as the bill line, and both were being stored under one name. Each is now stored once. Nothing needs redoing: open the drawing and the missing quantities store themselves.
- **The message says what failed.** If quantities ever can't be stored, it now reads "could not store quantities for …, its markups are not affected" instead of suggesting the scope was lost.

## 0.3.182 — 2026-12-22

### Sheet list

- **Every markup on a sheet shows its colour in the sheet list.** The coloured dots beside a sheet's page number showed only the scopes on it. Rectangles, clouds, text boxes, arrows, pen strokes, dimensions, and highlights, rectangles and other markups made in Bluebeam now add a dot in their own colour. Each colour gets one dot, scopes come first, and pointing at the dots says what they are. A highlight in no scope has no colour of its own and shows a hollow dot. Links between sheets get no dot. A sheet with only these markups is still not counted as having takeoff.

## 0.3.181 — 2026-12-21

### Quantities

- **Tracing a crosshatched ceiling follows its drawn edge instead of zig-zagging.** On a crosshatch at 45 degrees to its field, the traced outline ran along the ends of the hatch strokes and cut the corners off, which made the perimeter about 30% too long and threw off trim and panel counts. REDBEAM was taking the hatch's second set of strokes for edges. The outline now sits on the drawn edge and turns at its corners. Areas traced with an earlier version keep their old outline; trace them again to fix them. A hatch with no line drawn around it is still outlined from its stroke ends ([#279](https://github.com/aaronmcelwee/redbeam/issues/279), [#247](https://github.com/aaronmcelwee/redbeam/issues/247)).

## 0.3.180 — 2026-12-18

### Saving

- **A drawing Windows will not add to is still saved.** REDBEAM saves by adding a small update to the end of the drawing. On some drawings, usually one that has taken thousands of these updates, Windows refuses to make the file any bigger ("file system limitation"), and every auto-save failed. When that happens REDBEAM now writes a fresh copy of the drawing with the update and puts it in place of the old one, so the work is saved and later saves work again ([#290](https://github.com/aaronmcelwee/redbeam/issues/290)).

## 0.3.179 — 2026-12-18

### The takeoff skill AI apps get

- **A shorter takeoff skill with no conflicting rules.** The precon-takeoff skill AI apps get is about 700 words shorter. Rules that were said twice now appear once, job-by-job stories are folded into the rule they taught, and trim, keynote and wording rules point to the one skill that owns them (precon-intake, reading-drawing-sets, precon-language, scope-drafting) instead of restating them. Its description now opens "Step 2 of 5 (takeoff)". No step was removed. Synced from the team skills repo (fingerprint e6727a7904de).

## 0.3.178 — 2026-12-17

### AI apps

- **Ceiling tags with the height drawn above the code are found.** Some drawing sets (Revit tags with the height oval over the code) put the ceiling height above the code instead of under it. Tracing an area from its tag, and checking areas against their tags, found no tags on those sheets. Both now read the height on either side, and each height belongs to one tag, so a stack of tags is not mixed up ([#285](https://github.com/aaronmcelwee/redbeam/issues/285)).
- **Checking a sheet's scale no longer reads window and wall type marks as grid bubbles.** A type mark drawn in a circle the size of a grid bubble, repeated along a row, was paired with nearby dimensions and gave nonsense scales. A grid line has one bubble at each end, so a label that repeats along a row is now left out. When the dimensions found still don't agree, the answer says so and suggests measuring one long dimension by hand ([#286](https://github.com/aaronmcelwee/redbeam/issues/286)).

## 0.3.177 — 2026-12-17

### Quantities

- **"Counted by hand" scopes now show up in the bill of materials.** A hand-counted scope (no product layout) used to give no lines at all, so counted items, like fins, devices or hangers, never reached the estimate. Each one now gets a Count line in EA, plus Length, Area and Perimeter when it holds runs or areas. Each sheet is measured at its own scale ([#281](https://github.com/aaronmcelwee/redbeam/issues/281), [#158](https://github.com/aaronmcelwee/redbeam/issues/158)).
- **Every count point counts.** An AI app can put a whole row of count points into one markup. The scope counted that as one item, and now it counts every point, the same as clicking each one.

## 0.3.176 — 2026-12-16

### AI apps

- **Checking a sheet's scale finds the grid dimensions among other numbers.** When an AI app checked the scale against the grid dimensions written between the bubbles, every short number near those bubbles counted too (room numbers, tags, levels). On a busy metric plan they outnumbered the real dimensions, so the check said there was nothing to compare against even when 7000 mm and 3000 mm grid strings agreed on 1:100. It now goes with the largest group of dimensions that agree with each other, and lists those first ([#283](https://github.com/aaronmcelwee/redbeam/issues/283)).

## 0.3.175 — 2026-12-15

### AI apps

- **Agent calls no longer give up while REDBEAM sits behind your other windows.** Windows was slowing the main REDBEAM window down whenever it was covered or minimized, which is exactly where it is while an AI app works in it. A slower read, such as pulling the lines along a long dimension string, could then fail with "no window answered within 20s" even though it was still running. The main window now keeps full speed when it's out of sight, as every other REDBEAM window already did ([#257](https://github.com/aaronmcelwee/redbeam/issues/257)).

## 0.3.174 — 2026-12-15

### The takeoff skill AI apps get

- **Questions come as pick lists.** The precon-takeoff skill now tells AI apps to ask you through the app's own question pop-up (single- or multi-select options, their recommendation first) instead of making you type: approving or correcting the scope definition, longer stock, half or quarter yield. Typing is only for what no list can hold; apps without a pop-up offer short numbered options. Synced from the team skills repo (fingerprint 6979e571ddb2).

## 0.3.173 — 2026-12-15

### The takeoff skill AI apps get

- **How far a section or detail reaches, and the trim each edge needs.** The precon-takeoff skill now tells AI apps how far a section or detail applies along a ceiling edge (tagged, TYP, SIM, keynotes, detail titles, and when two edges count as the same condition), and which trim an edge needs from the height of the ceiling beyond it: wall angle where the surface beyond is lower, a finished edge trim where it is higher, open to structure or open air, and a flush trim where it is level. Synced from the team skills repo (fingerprint 8d6a2a0fca54).

## 0.3.172 — 2026-12-15

### The takeoff skill AI apps get

- **Project files come only from the synced SharePoint folder.** The precon-takeoff skill now tells AI apps to find, read and save drawings, takeoffs and other project files only in the SharePoint library that OneDrive syncs to the PC, never through a SharePoint or Microsoft 365 connector or a browser. If the library isn't synced, the agent stops and tells you how to sync it. The skill also points to the precon pipeline by its new name, Process a Pre-Con Request. Synced from the team skills repo (fingerprint be377bfde26b).

## 0.3.171 — 2026-12-14

### Fixes for AI apps doing a takeoff

- **Finding a panel grid under a hatch reads the grid, not the hatch.** A ceiling drawn as a 24" x 48" panel grid with a 45-degree hatch over it used to come back as a 3" grid at 45 degrees, because the hatch has far more line in it than the grid. When the strongest lines run one way only and nothing crosses them, REDBEAM now tries the next strongest directions and reads the grid whose lines cross. Asking for an angle still reads the lines at that angle.

## 0.3.170 — 2026-12-13

### Fixes to quantities

- **Baffle and plank runs no longer end in a piece too short to hang.** A 24'-4" run on 8' stock used to lay 8' + 8' + 8' + 4", and the 4" piece can't be hung. Now no end piece is shorter than 2': the joint next to it moves back, so that run lays 8' + 8' + 6'-4" + 2', and every other joint stays where it was. A scope can set its own shortest end piece (minPieceLength), or 0 to turn this off.
- **"Quarters", "1/4" and "¼" now mean quarter yield.** Writing the yield as "quarters" used to fall back to whole lengths, so an 8'-4" tail on 16' stock took a whole stick instead of a 3/4 piece. The same goes for halves and thirds.

## 0.3.169 — 2026-12-12

### Fixes for AI apps doing a takeoff

- **Baffles drawn as two faces are counted once, even with lights and sprinkler lines between them.** Reading a baffle field drawn as pairs of lines (each baffle's two faces) with light fixtures and sprinkler lines in the bays used to give about three times too many baffles at a fraction of the real spacing (184 at 3 5/8" instead of 56 at 13 1/2"). REDBEAM now finds the spacing the baffles repeat at, keeps the lines that repeat with it, and leaves the other lines out, saying how many it left out.

## 0.3.168 — 2026-12-11

### Fixes for AI apps doing a takeoff

- **Search and scale reading now see CAD text kept as comments.** Drawings exported from AutoCAD can keep their text (material tags like "MT-02", "SCALE: 1:75") as comments authored "AutoCAD SHX Text" instead of real text. Searching a sheet and reading its scale missed all of it. That text is now read with the rest of the sheet, and sheets read before are read again.
- **Repeated bookmark names are flagged.** When a PDF's bookmarks give many pages the same name ("PLANS" on 9 pages, "A000" on 13), the sheet list an AI app reads now says so and points it at the title block for the real sheet numbers.

## 0.3.167 — 2026-12-11

### Takeoff instructions for AI apps

- **The takeoff instructions now say how to connect the project folder in ChatGPT and Codex too.** In Claude it is still **Add folder**; in ChatGPT or Codex it is the chat's working folder.
- **Problem reports go to REDBEAM's maintainer without naming a person.** The instructions no longer name anyone, so they read the same for every user on every PC.

## 0.3.166 — 2026-12-10

### Fixes for AI apps doing a takeoff

- **An AI app's close-up pictures now show the comments on the sheet.** When an AI app took a close-up of a sheet, or a picture of a sheet other than the one on screen, its text boxes, clouds and callouts were left out, so it could not check where they had landed. They are now drawn, along with dimensions.
- **A close-up no longer shows an old copy of a comment.** After a comment was deleted and made again, a close-up could still show the copy from the last save instead of the comment as it is now. The saved copies are now left out of the picture, as they already were in the window.
- **Clearer panel sizes for AI apps.** The panel settings an AI app reads now say that the panel length runs along the layout direction and the width across it, so panels on an elevation no longer come out turned 90 degrees.

## 0.3.165 — 2026-12-10

### Takeoff instructions for AI apps

- **The takeoff instructions now cover ChatGPT as well as Claude.** The setup line says to turn on **Let AI apps use REDBEAM**, then **Add to Claude** or **Add to ChatGPT**.
- **A takeoff no longer starts a submittal.** The instructions still say how to leave a won scope ready for shop drawings, but the submittals team now picks it up with their own tools; an AI app doing a takeoff never starts one itself.

## 0.3.164 — 2026-12-09

### Fixes for AI apps doing a takeoff

- **A comment an AI app adds lands on the sheet it names.** Adding several notes to different sheets in one go put every one on the sheet the AI app happened to be on. Each note now goes on the sheet it was meant for.
- **An AI app can resize a text box or cloud it added.** Giving a comment markup a new shape failed with an error, so a text box whose words were cut off could only be deleted and made again. It can now be reshaped in place.
- **A layout can start exactly on the edge of an area.** Picking the start point right on the field's edge, the usual place to start, was refused as "outside the area". A point on the edge is now accepted.
- **Two open PDFs with the same file name are told apart.** When two tabs held files with the same name from different folders, an AI app naming the file was sent to the wrong PDF and told to open it. It now goes to the one it was working in, or is asked to give the full path.

## 0.3.163 — 2026-12-09

### Closing REDBEAM

- **REDBEAM closes straight away when your work is already saved.** Closing used to save every open PDF again, one after another, even when REDBEAM had already saved each change by itself. Each of those saves took about 14 seconds on average (up to a minute and a half on a big set), so with a few PDFs open the window could hang around for a minute before it went. Now a PDF that has been saved since its last change is left alone, and the ones that do still need saving are saved together instead of in turn. Unsaved work is still saved before the window goes, exactly as before.

## 0.3.162 — 2026-12-09

### The takeoff skill AI apps get

- **When something is missing, the skill now checks setup for you.** If REDBEAM's AI control or the project folder isn't connected, the precon-takeoff skill now runs the Maxxit setup check for takeoff ("check precon-takeoff") instead of only pointing to the setup skill. Synced from the team skills repo (fingerprint 902e5d867c5f).

## 0.3.160 — 2026-12-08

### Fixes for AI apps doing a takeoff

- **A new scope with no product is a plain scope, not a baffle.** When an AI app made an area scope meaning to pick the product later, REDBEAM quietly made it a baffle and asked for baffle sizes. It is now a custom assembly, measured as plain square feet (or length, or count), the same as a scope made in the app.
- **A cutout made for one scope only cuts that scope.** Where two scopes' areas overlap, an AI app adding cutouts in a batch for one scope also cut holes in the other, and a second cutout for the other scope then failed. Each cutout now cuts only the scope it names.
- **Scales are read right when a number sits in front of them.** A drawing title like "01 1/8" = 1'-0"", or a view number on the same line as its scale, was read as a 1 1/8" or 1 3/8" scale. REDBEAM now reads only the scale (1/8", 3/8").
- **Checking a written dimension works before a scale is set.** An AI app checking a dimension on a sheet with no scale yet got no answer; it is now checked against the scale the sheet states.
- **A saved working copy's path uses one kind of slash.** The path an AI app got back for a working copy in a subfolder mixed backslashes and forward slashes.

## 0.3.158 — 2026-12-08

### The takeoff skill AI apps get

- **AI apps get the team's current takeoff skill.** The precon-takeoff skill REDBEAM hands to Claude and ChatGPT at the start of a session now comes from the team's shared Maxxit skills, the one copy everyone edits. It adds the newer takeoff rules: read every keynote and general note on a ceiling plan before measuring, check every traced side against the architect's lines, measure every tagged ceiling, and leave the takeoff ready for the shop-drawing submittal.

## 0.3.157 — 2026-12-07

### Tabs

- **The +N button at the end of the tabs opens again.** With more PDFs open than fit, clicking **+3** (or whatever the count is) showed nothing, so the PDFs behind it could not be reached. It now drops a list of the hidden PDFs under the button: click one to switch to it, or its X to close it. Escape or a click elsewhere closes the list.
- **The PDF you switch to always has a tab you can see.** Picking a PDF that was hidden behind +N used to leave it hidden, with no tab lit. Its tab now takes the last place in the strip, and the PDF it pushed out goes behind +N instead.

## 0.3.156 — 2026-12-04

### Sheet names in an AI app's takeoff pictures

- **Takeoff pictures name the right sheet even straight after a file opens.** An AI app asking for takeoff pictures just after opening a file could be told a picture was on "Page 37" instead of its sheet number. It now waits for the sheet names to be read first.

## 0.3.155 — 2026-12-04

### Takeoff pictures for an AI app's own proposal

- **AI apps can take pictures of the takeoff without making the estimate package.** Claude or ChatGPT can now ask REDBEAM for the takeoff as images to put in a proposal of their own: the same look as the estimate PDF's snapshots (the drawing dimmed grey, the installed product bold in the scope's colour, offcuts faded, trim on the edge), one area to an image, with nothing written on it, since a proposal has its own titles and captions. It can ask for every area or one per scope, with a key plan of each sheet first, and have them written to a folder or sent back a few at a time. Nothing on your screen moves while it works.
- **Open-cell and other custom patterns show their members in the estimate PDF's snapshots.** They were drawn as a flat wash of the scope's colour.

## 0.3.154 — 2026-12-04

### AI sessions

- **Nothing stacks over the drawing any more.** When an AI app worked in a PDF of its own, a dark bar at the top of the sheet said it was "operating this PDF" and that "the view follows it", and it sat on top of other messages and the agent's own label. The view has not followed an agent for a while: your view is yours, and the agent works in its own. The bar is gone. The dot on the tab says whose PDF it is, the agent's cursor says what it is doing, and **Make this tab mine** is now on the session's card in the Agents list.
- **An agent's label steps out from under messages.** A label held at the edge of the sheet, or waiting in the corner, now moves below the status message, the title-block card or the callout list instead of hiding under them.

## 0.3.153 — 2026-12-04

### Scale regions

- **Scale regions stay put on the drawing.** The dashed box and label of a scale region slid the opposite way to the sheet whenever you panned or zoomed, so it looked like it covered the wrong part of the drawing. Only the picture was off: the region saved in the PDF, and the scale used for every measurement inside it, were always in the right place. The box now moves with the sheet.

## 0.3.152 — 2026-12-03

### Takeoff guide for AI apps

- **Takeoffs are saved next to the drawings, as one file.** The takeoff guide REDBEAM hands Claude and ChatGPT now has them keep a single working copy in a `Takeoff` folder beside the client's drawings, save over it every time instead of making r2 or r3 revisions, and put the proof images in the same folder.
- **One scope per ceiling type.** Areas with the same product, size, finish and spacing now go in one scope even across rooms, each with its own direction and origin. A separate scope is made only where one of those differs.
- **The scope is shown everywhere it appears.** Beyond the ceiling plan, the AI app checks sections, details, elevations and renderings, marks each place up with a note saying what it shows, and shows you a close-up of each instead of just saying the sheet was checked.
- **A save blocked by OneDrive asks you first.** If another app wrote to the file, the AI app tells you and asks how to go on before it saves a copy.

## 0.3.151 — 2026-12-02

### Saving in OneDrive and SharePoint folders

- **A save waits for OneDrive instead of giving up.** While OneDrive or SharePoint is uploading a PDF, or bringing down a newer version, it holds the file for a few seconds (longer for a big set). A save that arrived then used to fail at once with "open in another app", and an AI app would save a copy. REDBEAM now waits and tries again for about 30 seconds. If the file is still held after that, it keeps trying every 30 seconds by itself, so nothing waits for your next change to be saved.
- **A newer version from another computer is merged, not overwritten.** If OneDrive brings down a version someone saved on another computer while you work, your next save takes their changes in and saves both, the same way as 0.3.150 does for an AI app in the same PDF.

## 0.3.150 — 2026-12-02

### Saving with an AI app in the same PDF

- **Two saves into one PDF now end with both.** When Claude or ChatGPT is working in a PDF you have open, and a save finds that something else saved into it first, REDBEAM now brings those changes into what you see and saves everything together. It used to refuse ("someone else saved a takeoff into this PDF") and leave the AI app to save a copy, with the takeoff split between two files. If the same markup was changed in both places, the version open in this window is kept, and the status bar says so. Something the other side removed is removed here too, unless you changed it.
- **Moving to another tab no longer pulls a PDF out from under an AI app.** A tab you leave stays loaded while an AI app is working in it, however long its last step has taken. Before, a step that ran past two minutes could have the tab closed and reopened under it, which is what made its next save fail.

## 0.3.149 — 2026-12-01

### One toolbar, showing only what you need

- **One bar, one height.** The toolbar under the drawing is now a single bar, as narrow as what it holds. Pan and Select are always first; the sheet, zoom and scale are always last. The separate strips for markup properties and for Line, Arc and Circle are gone: those controls now sit in the bar itself.
- **Take off asks which scope.** At rest the bar shows Markup and Take off. Take off lists your scopes; pick one and the right tool is in hand. While you draw, the bar shows the scope with its running total, only the tools that scope counts (Area and Cutout for an area scope, nothing extra for a length or count scope), and Done.
- **Scope setup and switching in one place.** Click the scope in the bar to switch scopes, or for an area scope to set its direction or where its pattern starts.
- **Highlight, Dimension and Link are in the Markup menu**, with Text, clouds, shapes and the pen. A markup tool shows its colour, line width and text size in the bar, with Done.
- **Selected markups.** With markups selected, the bar shows how many, Move to (another scope) and Delete.
- **Zoom.** Zoom in, zoom out, Fit and Zoom to a box are in the zoom menu (Z still zooms to a box). A sheet with no scale says "No scale" in amber.

## 0.3.148 — 2026-11-30

### Bring a Bluebeam takeoff into scopes in one step

- **Sort Bluebeam markups.** A PDF marked up in Bluebeam now opens with an offer in the Takeoff pane: "12 Bluebeam markups are not in a scope yet. Sort into scopes…". The sort groups them the way Bluebeam's Markups list does (by subject and label, or by colour, layer, author or type), filters by type, colour, layer or sheet, and shows each group's total. Each group goes to the scope with its name, a new scope, or stays pending. One click brings them all in, on every sheet, as a single Ctrl+Z. It is also in the file's ··· menu and the command palette.
- **Plain shapes stay Bluebeam markups.** Rectangles, circles and polygons drawn without measuring (a coloured box marking a spec section, say) are no longer taken for areas, so a sheet with no scale no longer asks for one because of them. You can still sort a group of them into a scope if they really are takeoff.
- **Bluebeam's scales and counts come with the file.** A sheet Bluebeam scaled opens with that scale (and its viewports as scale regions) when REDBEAM has none for it. A Bluebeam count comes in as one count per point. Pending markups show in their Bluebeam colours, dashed, until they are in a scope.
- **Claude and ChatGPT sort in one call.** New sort_bluebeam_markups lists the groups, then brings them in with apply. It replaces accept_imported.

## 0.3.147 — 2026-11-30

### Delete a scope, or every markup, in one step

- **Delete a scope and its markups.** Right-click a scope in the Scopes list and choose Delete scope, or open the scope and press Delete with nothing selected. The scope and every markup in it, on every sheet, go at once after one confirm. The scope's menu has it too.
- **Delete all markups.** The file's menu (the ··· beside Export) has Delete all markups. It takes every area, run, count, note and link in the file in one step and keeps the scopes and sheet scales.
- **One Ctrl+Z brings it all back.** Either delete is a single undo step, and undoing a scope delete puts the scope back where it was in the list.
- **Claude and ChatGPT clear a file in one call.** New delete_markups takes everything, or what matches a scope, kind, sheet or list of ids. New delete_scope removes a scope with its markups. Clearing 748 markups used to take one call each and over 15 minutes.

## 0.3.146 — 2026-11-29

### Agent tools: notes found, folders made, sheet numbers read right

- **Text typed into a note is searchable.** Words in a PDF's FreeText notes now join the sheet's text, so find_text and the sheet list see them. Sheets indexed before this are read again once.
- **Dashes match.** find_text treats a hyphen, an en dash and an em dash as the same character, so "A-101" finds "A–101".
- **Copies and exports go anywhere.** save_copy and exports make any folder on the path that is not there yet.
- **A project number is not a sheet number.** A number that every sheet's bookmark shares is no longer taken as the sheet number.

## 0.3.145 — 2026-11-29

### Stored primitives: four ceiling systems as cut lists

- **Products that keep their parameters (beta).** An agent can save a primitive, a named and versioned product with its own sizes and spacings, into your library. You approve each version once, in the scope's Setup, and later jobs start from it. A scope keeps the version it was made with, saved in the PDF.
- **Parallel Open Cell, factory cut.** The first primitive takes the frame (mitred, square or none), main and cross centrelines, the longest factory piece and how seams fall. It lays every island out on its own, and one island can have its own spacing or exact size. The summary is the shop's cut list: one line per finished piece with its count and linear feet, a total, and seams, crossings and mitred corners. Change the longest piece and the pieces recut themselves.
- **See what a primitive is built on.** View primitive, in the scope's Setup, draws any island to scale with its frame, mains, cross members, seams and hangers. Beside the drawing are the rules the primitive follows, every variable with its value and default and the islands that differ, the component sizes (member section, longest factory piece, largest and smallest opening, pieces per island) and the suspension (hanger spacing, first hanger from the end, hangers per island).
- **Three more primitive systems.** Besides Parallel Open Cell, an agent can now store linear baffles (on-centre spacing, factory pieces with splices, end caps, every piece on its own hangers), linear planks on carriers (ripped edge rows, staggered end joints, a clip wherever a row crosses a carrier, perimeter trim) and lay-in panels in a tee grid (centred borders, main and cross tees, cut border tees, wall angle, hanger wires). Panels count each and never add to linear feet. The viewer draws each one with its own components and suspension.
- **Clearer custom patterns.** A recipe that is refused now says which field and why. Hardware can count on several layers at once, and two hardware items with the same name no longer share one count. Layers with the same name show as one line. Members can run across the pattern, so one scope can hold both directions of a grid. Tiles no longer repeat each line as ", whole" when nothing was cut.

## 0.3.144 — 2026-11-28

### Claude and ChatGPT are told which PDF a call went to

- **Two PDFs open, no file named.** When a chat had opened two PDFs and asked for something without saying which one, REDBEAM answered for the last one opened and said nothing. The answer now names the PDF it used and the other one the chat has open, so a reading from the wrong file is noticed.

## 0.3.143 — 2026-11-27

### A second trace on the same sheet starts sooner

- **The sheet is drawn once.** To check a hatched ceiling against what is on the page, REDBEAM drew the sheet again for every trace an agent asked for. It now keeps that drawing while the agent stays on the sheet, which takes about a second and a half off each later trace of a dense sheet. The outlines are the same.


## 0.3.142 — 2026-11-27

### Agents follow the latest takeoff skill

- **Spacing and scale checks are stricter.** Agents now check a sheet's scale against two written dimensions, one across and one down, and against a drawn bay, and tell you about any difference before giving quantities. Written bay sizes on lighting or power plans count as a second source for spacing, but are reported as plan-family, not as a detail.
- **Layouts start from a drawn member.** Agents place the pattern origin on a drawn member rather than the area edge, skip an odd first bay, and check the far edge for drift, not just the count. Column notches are sized to the short runs drawn around the column.
- **Better stock checks.** Agents try each stock length you name, read the full piece list, and reject any layout that leaves a piece under 2'-0".
- **Questions get re-checked, and feedback is offered.** When you question a check, the agent works it out again from the drawings. At the end of a session it lists the REDBEAM problems it hit and any skill improvements, and sends only the ones you approve.

## 0.3.141 — 2026-11-27

### Suggest a skill improvement

- **Ideas for how agents do takeoffs.** Settings › About now has **Suggest a skill improvement**, beside Report a bug (also in the prompt). Pick the skill (Takeoff, Intake, or Not sure), say what the agent should do differently, and why. It goes to the same place as a bug report and is queued for review; nothing changes in the skill until its owner approves.
- **Agents can suggest too.** Claude and ChatGPT have a new tool to send a skill suggestion. They show you what they would send and send it only once you agree. At the end of a session they also list the REDBEAM problems they hit, so you can choose which to report.

## 0.3.139 — 2026-11-27

### Drawing colours: Dark, Dark gray, True black and Sepia

- **Show the sheet dark or warm.** The zoom menu under the drawing and Settings › Drawing › Appearance now have Drawing colours: Normal, Dark, Dark gray, True black and Sepia. The dark ones turn the paper dark and the linework light, and keep the drawing's own colours recognisable, so a red line stays red. Sepia warms the paper and browns the ink. The thumbnails follow.
- **Only the screen changes.** The PDF, saving, exports, printing and the pictures AI agents take keep the drawing's own colours. Your markups keep their scope colours in every mode, so they still match the sidebar.

## 0.3.136 — 2026-11-27

### Layout settings belong to each scope

- **Each scope sets its own layout.** Where its areas start (a corner, or automatic with one grid across the sheet or each area on its own) is now in the scope's Setup, beside Seams and Direction.
- **Each scope chooses what its preview draws.** Material past the edge, suspension rails, perimeter trim and seams switch on and off under the scope's "Show layout on sheet". Settings keeps only the one switch that shows or hides every layout.
- **Nothing moves on its own.** Scopes you already have keep the values the old global settings held until you change them on the scope. Agents read and set the same settings per scope.


## 0.3.134 — 2026-11-27

### Settings stay as you set them after an update

- **Settings no longer reset.** A switch such as the Custom patterns beta could turn itself back off after an update. A REDBEAM window opened before the change still held the old value and wrote it back the next time it saved anything. Each window now saves only the setting you changed and picks up changes made in other windows.
- **A copy on disk.** Settings are also kept in a file in your Windows profile, so an update that closes REDBEAM straight after a change, or a reset of the built-in browser's storage, can no longer lose them.

## 0.3.133 — 2026-11-27

### A finished agent session stays finished

- **Nothing runs after an agent says it is done.** Once an agent ends its session, anything it sends afterwards, one request or several sent together, is refused and changes nothing. Before, a group of requests sent after the end still ran and brought the session back. The agent is told to start a new session for a new job. Sessions you end yourself, or whose AI app dropped out, still pick up again with the agent's next request, as before.


## 0.3.132 — 2026-11-27

### Agents trace a dense sheet in about half the time

- **The sheet is read once.** When an agent traced hatched ceilings, REDBEAM went back to the PDF for the same linework on every pass and every call, which was more than half the wait on a dense sheet. It now reads the sheet once and works from that. The outlines are the same.
- **Piece lists a sixth the size.** An agent's piece list for a big scope was hundreds of pages of repeated labels. Every run and piece is still there, now as compact rows.
- **Fewer names in the way.** When an agent has two of its PDFs open and does not say which one it means, REDBEAM names only that agent's PDFs, not every tab in the window.

## 0.3.131 — 2026-11-27

### Cassette settings in the scope editor

- **New cassette fields in Setup.** Cassette L, Gap, Trim Len and Removable % sit with the other cassette measures, and a "Spacing from" choice records whether the spacing came from a section, detail, schedule or only the ceiling plan, with a note of where.
- **Cassette length is required.** A cassette scope is counted only once its length is set; it no longer borrows the stock length. Older cassette scopes show Cassette L as needed until it is filled in.
- **Widths must hold whole baffles.** A cassette width that is not a whole number of spacings is refused rather than counted, and Setup names the nearest widths that work (22 1/2" or 30" at 7 1/2").

## 0.3.130 — 2026-11-27

### Faster tracing of hatched ceilings for agents

- **Same outline, sooner.** Tracing a hatched or slatted field for an agent takes about a fifth less time on a full sheet, and returns exactly the outline it did before.
- **Slow traces explain themselves.** Each trace now reports how long reading the sheet, drawing it and tracing it took, so a slow sheet can be tracked down.

## 0.3.129 — 2026-11-27

### New agent tools appear after an update without restarting Claude

- **No restart needed.** An AI app left open while REDBEAM updated kept the tool list of the old version, so newer tools, such as sending several calls together, were missing until the AI app was restarted. REDBEAM now tells the AI app to read the list again each time it connects.

## 0.3.128 — 2026-11-27

### Cassettes counted as built, and joints that line up

- **Partial cassettes are their own line.** A cassette the field only partly covers is now counted as built to fit, with its baffles cut to the length the field gives them and your yield applied to those cuts. Before, every cassette the field touched counted as a full one, which on the Coinbase test gave 403 cassettes against 287 by area and about 200 extra baffles.
- **Cassettes get their own length, gap and removable share.** Agents can set the cassette length (it used to borrow the stock length), the gap between cassettes and the share that are removable, and REDBEAM warns when a cassette width does not hold a whole number of baffles, suggesting the nearest widths that do.
- **Usable cassette outputs.** Perimeter trim is in feet, and in pieces only when a trim length is set (no more "818 EA"). The installed baffle length is shown, and agents get a cassette piece list with every cut.
- **Joints line up across runs by default.** Seams now sit on common lines across the field unless a scope's Seams setting says free. Agents no longer band a field by hand to line them up, which counted every band edge as a run end.

### Safer agent takeoffs

- **Every cut says what it took.** When an agent cuts out part of an area, it is told the cut's own area and how much the area shrank, and why they differ (part of the cut lies outside the area, or was already cut). It can ask for the call to fail instead.
- **The right file, always.** With two or more of its PDFs open, an agent must name the file for anything that changes the takeoff or reads quantities, so it can no longer read an empty BOM from the wrong PDF.
- **Start points stay put.** An agent placing a layout start point at an exact spot no longer has it pulled to a nearby corner.
- **Spacing from the section.** Agents can measure a section or detail at its own scale, record where each scope's spacing came from, and see any scope whose spacing rests only on the ceiling plan.
- **Archived scopes keep their product.** Archiving now records a scope's product and settings, so a scope a file loses comes back with them.


## 0.3.127 — 2026-11-27

### Agents in Claude Code now receive the takeoff skill

- **The skill reaches every agent.** When a session started, Claude Code showed the agent only the session name and dropped the takeoff skill and the note on sending calls together. REDBEAM now sends them in a form every AI app shows. Screenshots asked for in a batch of calls are no longer dropped either.

## 0.3.126 — 2026-11-27

### AI agents get the latest takeoff skill, kept in step with yours

- **One skill, everywhere.** The takeoff skill REDBEAM hands Claude and ChatGPT now matches the one in your Claude account, including the sign-off checks, spacing sources and the steps that keep agents off your screen. A daily check keeps it current: when you change the skill in Claude, the next REDBEAM update carries it.


## 0.3.123 — 2026-11-27

### Files no longer lock after a scope is archived

- **"Part of the takeoff could not be loaded" is fixed.** Archiving a scope keeps its markups, but saving left the archived scope itself out of the PDF. On reopening, those markups had no scope to belong to, so REDBEAM refused to save into the file. Archived scopes that still have markups are now saved with them.
- **Files already affected open normally.** The missing scope comes back archived, under its old name, with its markups intact, and the next save repairs the file.


## 0.3.122 — 2026-11-27

### AI agents are told when to send calls together

- **Fewer turns per takeoff.** In a ten-project test no agent used the new batch call on its own. Now, when Claude or ChatGPT starts a session, REDBEAM tells it exactly where in a takeoff to send calls together: reading several sheets, setting scales, creating a scope with its areas, and the closing checks and save.


## 0.3.121 — 2026-11-27

### Lighter answers for AI agents

- **Reading linework costs about a third of the tokens.** When Claude or ChatGPT reads the drawing's own lines to measure a grid or a wall, REDBEAM now answers with compact rows instead of a labelled record per line. The numbers are the same.
- **A window full of tabs no longer slows every check.** With sixty PDFs open, each "what is open" check repeated every tab's owner. It now names only the tabs an agent opened.


## 0.3.120 — 2026-11-27

### Sharper agent takeoffs (Coinbase blind test fixes)

- **Every cutout counts.** When Claude or ChatGPT cuts several openings out of an area in one go, all of them are now cut, not just the last. A cutout that crosses the edge of an area trims the edge instead of leaving a hole that pokes outside it, and an agent's cut can be undone like any other step.
- **Traced fields match the drawing.** Tracing a ceiling field gives the same area however the agent frames it. Stair-stepped edges now follow the drawn wall, curve or slanted line, and an agent can choose to end the field at the hatch rather than the wall line.
- **Counts that agree.** End caps are counted one per run end, so 475 runs give 950. The piece list's stock figures now say plainly how much stock to order and why, and the pieces CSV has columns for start caps, end caps, connectors and joiners.
- **Better reading of sheets.** Two-line sheet titles are read in full, a scale check reads the sheet you asked about, and agents can read the shape and measured value of existing markups. An agent working across several open PDFs is told which file each call went to.
## 0.3.119 — 2026-11-27

### AI agents can do what you can

- **Agents can report a bug.** When Claude or ChatGPT hits a problem in REDBEAM, it can send a bug report the same way *Report a bug* does, with a picture of its sheet if that helps. The report says it came from an AI agent, and the agent tells you what it reported.
- **Agents can turn Bluebeam markups into takeoff.** An agent can convert the areas, lines and counts already drawn in a PDF into a scope, as *Convert the PDF's markups* does, cutouts included.
- **Agents can recolour Bluebeam markups.** Clouds, text boxes and arrows from other apps can be recoloured by an agent as well as moved and deleted, and saving writes the change into the PDF.
- **Agents can make links.** An agent can find every detail callout and sheet reference, as *Link detail callouts* does, and add links between sheets, as the Link tool does.
- **Agents can comment on drawings.** An agent can add text boxes, clouds, Cloud+ callouts, leaders with text, lines, shapes and pen strokes, and change their text and style, the same comment markups you draw.
- **Agents can read What's new and reset a setting.** An agent can see what changed in recent releases, and put a setting back to its default.
## 0.3.118 — 2026-11-27

### Faster AI agents that use far fewer tokens

- **Agents keep their speed when REDBEAM is behind another window.** While Claude or ChatGPT works, REDBEAM is usually covered by the chat or minimized, and Windows can slow a hidden app's clock to one tick a second. Many agent actions waited on that clock. They now wait for the work itself, and REDBEAM asks Windows to keep it at full speed in the background.
- **Several actions in one step.** Agents can send a group of actions together (read five sheets, or set up a scope and draw in it) and get every answer back at once, instead of taking a turn for each. Fewer turns is the biggest saving in how long a takeoff takes.
- **Answers are about 60% smaller.** What REDBEAM sends back to an agent is packed tightly, and a sheet's words come back as short rows. On an 80 MB set, the same 124 actions returned 0.68 MB of text instead of 1.81 MB, so chats run longer before filling up and cost less.
- **A lighter tool list.** The list of tools every chat loads before its first action is about 30% smaller, with nothing removed that an agent could do before.
- **Quicker waits after a change.** Making or changing a scope answers as soon as the change lands, instead of after a fixed pause.

## 0.3.115 — 2026-11-27

### Text boxes, clouds, leaders and shapes

- **Text box.** Press T, then click or drag a box and type. Click away or press Ctrl+Enter when you're done. Double-click a text box to change its text. Selecting text on the sheet to copy it now happens in the Select tool: drag over words where there are no markups.
- **Leaders with text.** The Leader tool works like Bluebeam's Callout. Drag from the thing you're pointing at to where you want the text, then type. The arrowhead sits on the thing, and the text box fits what you typed.
- **Clouds, and clouds with a leader.** Drag a cloud, or click its corners and double-click. Cloud + leader (Q) works like Bluebeam's Cloud+: draw the cloud, then click where the text goes.
- **Shapes and a pen.** Line, rectangle, ellipse, polygon and a freehand pen are in the markup menu beside Text, with keys R, E, N and P.
- **Colour, line width, fill, arrowheads and font size** are on a small bar over the dock while a markup tool is in hand or markups are selected.
- **Bluebeam can edit them.** Each is saved in the PDF as the markup Bluebeam itself makes, so Revu opens them as its own text boxes, callouts, clouds and shapes.

## 0.3.114 — 2026-11-26

### Arcs, circles and links between sheets

- **Arcs while you draw.** In Area, Cutout and Linear, press A (or pick Arc on the bar at the top of the drawing), click a point the arc passes through, then where it ends. The area and length follow the true curve.
- **Circles.** Press Shift+C, click the centre, then a point on the edge. Handy for round cutouts and round clouds.
- **Link tool.** Drag a box over a callout and pick the sheet it should open. The sheet named inside the box is listed first. Links are saved in the PDF, so they work in Bluebeam and any other viewer too.
- **Link all detail callouts.** REDBEAM reads every sheet and lists each reference to another sheet, like 3/A5.01. Click a row to see it on the drawing, untick any you don't want, and add them all in one step.

## 0.3.113 — 2026-11-26

### Opening several sets, counts and lengths, sharper thumbnails

- **Open several PDFs at once.** The Open dialog takes more than one file: hold Ctrl or Shift as you pick. Each one opens in its own tab, and the first is shown. Dropping several PDFs on the window does the same.
- **Count and Length are products.** The Product menu now lists Count and Length beside Panels, Planks and the rest, for things you tally (light fixtures, felt clouds) or measure by the foot (wall, individual baffles). Their totals show in the scope's summary and in the estimate. If you pick Count or Linear while an area scope is active, the warning offers to draw in a count or length scope instead, so nothing drawn is left out of the numbers.
- **Sharper, faster thumbnails.** Thumbnails fill their column and are drawn at your screen's own sharpness, so sheet titles can be read. Hold Ctrl and turn the mouse wheel over the thumbnails to make them bigger or smaller. More of them are kept ready, and the ones just below the pane load before you scroll to them.

## 0.3.112 — 2026-11-26

### Bluebeam markups can be moved, recoloured and deleted

- **Edit markups made in other apps.** Clouds, text boxes, arrows, dimensions and other markups made in Bluebeam or another app can now be selected in REDBEAM. Drag one to move it, pick a new colour from its menu, or delete it. They keep looking exactly as Bluebeam drew them.
- **Saved back into the PDF.** Saving writes the change into the original markup, so Bluebeam shows it moved, recoloured or gone. Nothing is doubled or dropped, and undoing a delete after saving brings the same markup back.
- **Dimensions stay dimensions.** A Bluebeam dimension is kept as Bluebeam's own markup rather than being offered as a length to take off.

## 0.3.111 — 2026-11-26

### Cloud slope and upturn taken back out

- **Clouds are counted flat again.** The slope and upturn settings added in 0.3.110 have been removed for now. Scopes count as they did before, and a scope that had them set simply ignores them.

## 0.3.110 — 2026-11-26

### Agents count clouds from the plan

- **Slope and upturn on a cloud.** An agent can give a scope a slope angle and an upturn height. The bill of materials then shows the cloud's true face area, the upturn round its edges and the length of the fold line, all worked out from the areas drawn on the plan.

## 0.3.109 — 2026-11-26

### Agents match a hatch to the legend

- **Which legend mark is this hatch?** An agent can read a hatch on a plan and compare it with every swatch in the legend: the way its lines run, how far apart they are, and how dense it is. It gets back the best match and the near misses, so a hatched ceiling can be tied to its product without guessing.

## 0.3.108 — 2026-11-26

### Agents split a field by the way its members run

- **Lay out by direction.** An agent can split a field drawn in several directions, like chevron wings or rooms turned against each other, into regions by the way the members run. It gets each region's outline and angle, ready to draw as its own area with its own direction.

## 0.3.107 — 2026-11-26

### Going to an agent's sheet, and slow answers

- **Go to where an agent is working.** Clicking an agent's PDF in the Agents list takes you to the sheet it is on, including when that PDF is the one you already have on screen and however its path was typed.
- **A slow answer no longer invites a double.** When the window is too busy to answer an agent in time, the agent is now told its request was delivered and may still finish, and to check before sending it again. Before, it was told no PDF was open, and a retry could draw the same markup twice.


## 0.3.106 — 2026-11-26

### Agents count baffles that mix two members

- **"Beam every Nth member, Slab between."** An agent can set a baffle scope so every Nth line is a different member, such as a beam with slabs between. Those lines are counted and ordered as their own stock, with their own installed length, and the members between keep the main stock line under their own name. Lines are counted from the first line of each area, so a hole or notch never shifts which ones are beams.

## 0.3.105 — 2026-11-26

### Agents check and count layouts more reliably

- **Close-ups show the layout.** An agent's close-up of part of a sheet now shows the layout preview, as your window does, so it can check a layout without zooming your window.
- **Saving a pattern reports the right numbers.** An agent saving a custom pattern no longer sees "pick one from the library" after a save that worked, and the counts it gets back come from the pattern it just saved, not the one before.
- **No slivers at the edge of a grid.** An area drawn exactly a whole number of tiles or panels wide no longer counts thin cut pieces along its edge, and one drawn a hair smaller no longer cuts its whole last row. An edge within 1" of a grid line counts as on it.
- **Clearer start points.** An agent asking how the layout starts each area is now told plainly: a start point set on an area always wins, and "Lay each area out on its own" only matters when the start is Automatic.
- **Scopes change product in one step.** An agent can turn a custom pattern scope into a baffle (and back), and can create a scope with its custom pattern in the same step.
- **Beams told from slabs.** When an agent reads a drawn pattern where some members are drawn differently (beams as double lines, slabs as single ones), it is told which is which and how often each repeats, instead of a wrong spacing.
- **Hatched fields traced from the right lines.** Tracing a hatched ceiling follows the hatch under the point the agent gave, not a denser hatch next to it, and tells the agent what else it saw so it can try again.

## 0.3.104 — 2026-11-26

### Agents catch long runs and copy floors in one step

- **Runs longer than the stock are flagged.** When a run is longer than the stock it is cut from, an agent's parts list now says so: how many runs, the longest, how many joints that makes, and the shortest stock that would run them all in one piece.
- **Copy a scope's areas to other floors at once.** An agent can copy every area of a scope from one sheet to the same spot on several other sheets in one step, nudge a sheet that does not line up exactly, and keep each area's start point and direction.
- **The frame round a whole field.** An agent can read the length of the frame around a scope's whole field on each sheet. Edges two areas share, like the fold line between chevron wings, are counted once and reported separately.

## 0.3.103 — 2026-11-26

### Sheet names with brackets no longer stop the save

- **Saving works when a sheet name has a bracket in it.** A sheet name read off the title block with a stray ")" or "(" (or a backslash) was written into the PDF in a way that broke the file's page names. The next save then failed with "Failed to parse PDF document … Expected next byte to be 47 but it was actually 41". Names are now written safely, and they show exactly as read in REDBEAM, Bluebeam and every PDF viewer.
- **Files already affected save again.** When REDBEAM finds page names an earlier version broke, it reads past them and the next save writes them correctly, along with your takeoff.

## 0.3.101 — 2026-11-26

### Agents read drawn grids and check layouts with less work

- **Agents start an area on the drawn grid.** An agent can now start an area's layout on the nearest crossing of the panel or tile grid drawn in it, instead of measuring the grid off screenshots. On the NOIC takeoff that was 40 areas set by hand.
- **Agents read a drawn grid.** A new tool reads a panel or tile grid off the drawing: its module both ways, rows and columns, its angle and where it starts. Grids drawn in double lines are read at their centres.
- **Counts per area.** The parts list an agent reads can now give each area's own counts as well as the scope's, so drawn and counted numbers can be compared room by room.
- **Smaller parts lists for agents.** An agent can ask for the parts list of one scope or a few, and have each scope's note said once, so a big takeoff's list no longer fills its memory.
- **Check images saved to a file.** An agent can save a picture of a sheet, with the takeoff drawn on it, to a file it names, so it can send you check images without driving the window.

## 0.3.100 — 2026-11-26

### You and an agent in the same set, each with your own view

- **An agent no longer moves your screen.** When Claude or ChatGPT worked in a set you had open, it worked through the sheet on your screen: it turned your page and zoomed your view to wherever it was working. Each AI session now has a view of its own inside the PDF, with its own sheet, zoom and selection. It turns its own pages and draws, sets scales and deletes on any sheet while you stay exactly where you are, on a different sheet or the same one.
- **Agents no longer ask to work in your PDF.** The "Let it work there / Not now" question is gone. A session starts working in your open set straight away, and nothing waits on you.
- **Your tool, selection, panels and layout preview are yours.** An agent picking a tool, selecting markups, hiding markups for a clean screenshot or asking for a panel changes only its own view.
- **Go to where an agent is working when you want to.** Click its PDF in the Agents list and you land on the sheet it is on, with its cursor and what it is doing. Nothing takes you there unless you click.

## 0.3.99 — 2026-11-26

### Clicking a markup takes you to it

- **The view lands on the markup.** In a scope's Markups list, clicking a markup while zoomed in used to show the top-left corner of its sheet. It now centres the markup on screen, on another sheet or the one you are on.
- **Your zoom is kept when the markup fits.** If it would not fit at your zoom (zoomed all the way in on a large area), the view zooms out just enough to show all of it. It never zooms in on you.

## 0.3.98 — 2026-11-26

### Agents work better on big sets

- **Agents name the PDF they mean.** With several PDFs open, an agent's screenshot and reads now go to the PDF it names, not whichever one it opened last. A screenshot of any sheet is drawn on its own, without turning your view or the agent's tab to it, so several can be taken at once.
- **Sheet names from the title block, found automatically.** REDBEAM now finds where the sheet number and title sit on a set's title block by comparing sheets, and names every sheet from there with its full printed title. Tags on the drawing (like a ceiling type "CL201") are no longer mistaken for sheet numbers, sheet numbers like IB4.LL1 or IC8.0L1B are read, and portrait sheets in a landscape set get their own title block. Agents are shown the boxes it found, so they can check them and keep them in the file.
- **Searching a big set is faster.** Text is read by several readers at once, in the background, so an agent searching a 4,000-page spec gets through it in far fewer steps. A page that can't be read is listed with the reason, and the search carries on past it.
- **No more hanging deep in a spec book.** Reading thousands of pages in one go used to fill the PDF reader's memory until it gave up, a few thousand pages in. Readers are now swapped for fresh ones as they go. If a reader stops anyway, REDBEAM starts a fresh one and the agent is told what happened, instead of waiting forever, and other calls on that PDF no longer queue behind a stuck one.
- **Agents pick up where they left off.** If the AI app restarts REDBEAM's connector, the agent keeps its session and gets its tabs back, instead of being asked to start over and finding its own PDF marked as someone else's.

## 0.3.97 — 2026-11-26

### REDBEAM learns where it gets in the way

- **Problems reach us without a bug report.** REDBEAM now quietly counts errors, saves into a PDF that fail, AI tool calls that fail or run long, slow sheets, and moments it got in the way: a button clicked over and over, a dialog closed without being used, an undo right after an action, a shape or calibration abandoned with Escape. The counts go to REDBEAM's update server every few minutes, in the background, so the rough edges get fixed in later updates.
- **Nothing of your work is sent.** No drawing, markup, quantity, screenshot or anything you typed, and file, project and scope names are taken out before anything leaves your PC. What goes is the app version, Windows 10 or 11, a random id for this copy and the counts.
- **You can turn it off.** Settings › General › Privacy › **Send anonymous error and usage signals**. Off, nothing is sent and anything not yet sent is thrown away.

## 0.3.95 — 2026-11-26

### Saving a big spec book works again

- **Takeoffs save into very large PDFs.** On a big set or spec book (over 128 MB, read in pieces rather than whole), saving stopped with "Maximum call stack size exceeded", and Save a copy failed the same way. REDBEAM was counting every object in the file in one step, and a spec book can hold hundreds of thousands of them. It now counts them one at a time, with no limit on the size of the file.
- **The same fix covers estimate exports** from those PDFs, and writing sheet bookmarks into a set with a very large number of sheets.

## 0.3.94 — 2026-11-26

### Updates wait beside Settings

- **No more update card over the drawing.** When a new version is ready, a blue **Ready to update** chip appears next to Settings at the bottom of the sidebar (and next to the version number on the start screen), instead of a card at the top that covered the agent banner and the sheet.
- **One click does the rest.** Click the chip to download and install. It shows **Updating** with the progress, then **Restart to update**. Clicking it never takes the keyboard away from what you are doing.
- **A failed download says so.** If the download fails, the chip turns red and says **Update failed**; click it to check again. Settings › About still has the full update details.

## 0.3.93 — 2026-11-25

### A tidier start screen

- **Recent files scroll in their own list.** A long list no longer runs off the bottom of the window or under the version number. The header, the window buttons and the footer stay where they are while you scroll.
- **Long names keep their ends.** A long file name is cut in the middle, the way File Explorer does it, so two takeoffs of the same set (for example "…TAKEOFF (takeoff)" and "…TAKEOFF (Claude)") can be told apart. The line under each name shows the folder the file is in.
- **Looks like Windows 11.** The list, search box and headings now follow Windows 11's own styles in Light and Dark, and a narrow window shows Open a PDF above the list.

## 0.3.92 — 2026-11-25

### Sheet names show as Bluebeam bookmarks

- **Named sheets get bookmarks.** When sheets are named from the title block (or renamed by an agent), REDBEAM now also writes one bookmark per sheet, in page order, so Bluebeam's Bookmarks panel lists the set. Before, the names went only into the page labels.
- **Your own bookmarks are kept.** If the file already has bookmarks, they stay as they are and the sheets go in one "Sheets" folder above them. Renaming sheets again updates REDBEAM's bookmarks instead of adding a second set.
- **Files you named earlier catch up.** A file named with 0.3.84 to 0.3.89 gets its bookmarks the next time you open it in REDBEAM.

## 0.3.91 — 2026-11-25

### Agents trace hatched ceilings

- **Agents find the edge of a hatched or slatted ceiling.** On drawings where every slat or wood-grain line is drawn, an agent could not find the boundary of the area: tracing landed on the hatching and the lines around it were lost in the clutter. A new agent tool, trace field, finds the direction of the hatch, follows it to where it stops, and checks the result against the sheet as you see it. One call returns the whole area with its outline, in about 2 to 4 seconds a sheet.
- **Columns come out as cutouts.** Round and square columns the hatch stops around are returned as cutouts with their sizes, and small specks are filled. The agent can also ask for every other area of the same ceiling on the sheet, while walls drawn with the same hatch are left out.
- **Get lines stays inside the box it was given.** Lines that run on past the box are now cut at its edge and marked, so an agent no longer picks up a corner from far away. An agent can also ask for lines in one direction only.
- **Outlines are checked before they are trusted.** When an agent draws an area, REDBEAM now warns it if the outline crosses itself, a cutout crosses the outline or sits outside it, or a corner lands off the drawing or in the title block.

## 0.3.90 — 2026-11-25

### A portable REDBEAM for PCs that will not run the installer

- **REDBEAM without installing it.** Every release now comes with a portable zip as well as the installer. Unzip it into Documents or onto the Desktop and double-click REDBEAM.exe. It needs no admin rights, which helps on PCs where the installer is blocked or fails.
- **Updates point to the new zip.** The portable copy tells you when a new version is out, and its button downloads the new portable zip instead of running the installer.
- **A clear message if WebView2 is missing.** If a PC does not have Microsoft Edge WebView2, REDBEAM now says so and offers Microsoft's download page instead of failing to open.

## 0.3.89 — 2026-11-25

### Agents get the takeoff skill from REDBEAM

- **Every AI agent that connects is handed the Maxxit takeoff skill.** When Claude or ChatGPT starts a session in REDBEAM, REDBEAM gives it the current precon-takeoff skill: define each scope for your approval first, then build the takeoff, then hand back quantities, call-outs and assumptions. The agent no longer needs the skill installed in its own app to follow it.
- **The skill looks for a typical module before assuming even spacing.** It now tells the agent to search for typical module and pattern details first, and to build a repeating module as a custom pattern when Custom patterns is turned on.
- **Agents say when they are waiting and when they are done.** The skill has the agent mark its session as waiting for you at the approval step and finish the session at hand-back, so the Agents list shows where each one stands.
- **Save tells an agent why nothing was written.** When REDBEAM has already saved a change automatically, an agent's own save now says so instead of only answering "unchanged".

## 0.3.88 — 2026-11-25

### Custom patterns (beta)

- **Products REDBEAM does not have yet, made by your AI agent.** Turn on Settings › Beta › Custom patterns. Then ask Claude or ChatGPT for a product such as triangle panels, a repeating "random" baffle module, panels on suspension rails, or an open cell ceiling with coffers in every other cell. The agent writes it as a pattern, shows it laid out on the sheet, and saves it on the scope.
- **Layers and hardware.** A pattern can stack several materials on one area: panels with rails across them, a grid with lay-in coffers, and so on. Hardware counts with them, for example hangers every 4' along each rail, clips where rails cross panel joints, end caps on each baffle, and trim around the edge. Each layer is drawn in its own colour, and you can hide any layer on the sheet.
- **You approve it.** A pattern an agent makes is a draft. It counts straight away, but its lines show as unverified in the estimate until you approve it in the scope's Setup. Choose "Approve, add to library" to keep it for other jobs, or "Use here only". When an agent later adds a layer, such as rails, only the new layer waits for you.
- **One product system.** Every built-in product (panels, planks, baffles, cassettes, linear parts) is now part of the same system as a one-layer product. Its counts are unchanged. With the beta on, Setup offers "Add layers" on a built-in product, so you can put rails or hardware on top of it.
- **Saved in the PDF.** A scope keeps its own copy of its pattern in the PDF, so it opens the same on another computer.


## 0.3.87 — 2026-11-25

### Markups stay on screen when you zoom in

- **Areas no longer disappear at high zoom.** Zooming in close to the edge of a large area, a ceiling zone or a pattern panel made it vanish once its middle was off screen, from about 400% and worse up to 6400%. Every markup now stays drawn for as long as any part of it is in view.


## 0.3.85 — 2026-11-25

### Agents work on other sheets without asking

- **An agent marks up a sheet you are not looking at, in the background.** When an agent working in your PDF adds a markup to a different sheet from the one you have open, it is written there straight away. You are not asked, and your sheet, zoom and tool stay where they are. Turning your pages or zooming your view still asks first.
- **A session whose app quits right away is cleared.** An AI app that closed within seconds of starting used to leave its session listed as Quiet until REDBEAM closed. It is now marked finished within seconds, like any other session that stops.

## 0.3.84 — 2026-11-25

### Sheet names from the title block

- **Point at the title block and every sheet is named.** If the sheet list shows the wrong names, such as a contract number on every sheet or "Page 14", click Read from title block under the list. Drag a box around the drawing number, then one around the drawing title. REDBEAM shows what each box reads, then reads the same two spots on every sheet and names them all.
- **The names are saved in the PDF.** They are written as the PDF's page labels, such as "A3001 - OVERALL SITE PLAN", so Bluebeam and other PDF viewers show the same names.
- **AI agents can fix sheet names.** Claude and ChatGPT can set the two boxes themselves, rename any single sheet, and see where each sheet's name came from, so they can spot a set that is named wrongly and fix it.


## 0.3.83 — 2026-11-25

### AI agents work beside you

- **Several AI sessions at once, listed under Takeoff.** Every Claude or ChatGPT chat that works in REDBEAM gets a session of its own, named for its app and the job it is doing, such as "ChatGPT · Nokia Canada North Campus takeoff". The title bar says only how many there are and whether one needs you. The right sidebar is split: Takeoff on top, and Agents in the bottom third, listing each session in its own colour with its whole name, what it is doing now, and its PDFs by name. Drag the divider to give it more or less room, or click its header to fold it to one line. Pick a PDF to look in on it as a tab of your own and work beside the agent.
- **The tab you are in shows its whole name.**
- **An agent can work in a PDF you have open.** It does not open a second copy: it joins yours as a guest, and your tab shows a dot in the session's colour. You can do a manual takeoff while the agent searches and marks up the same sheets. Your tab, your sheet, your zoom, your tool and your selection stay exactly where you left them.
- **Undo is yours.** Ctrl+Z takes back only your own work, never what an agent just drew, and an agent can undo only its own.
- **Bright cursors that say what the agent is doing now.** When you look at a PDF a session is working in, its cursor is on the sheet where it is acting, with the action and the session's name. The label only ever says what is happening now.
- **Waiting for you, and Finished.** A session that stops for your approval says what it is waiting for in the Agents list, and the title bar counts it. When it finishes, the PDFs it changed move to your own tabs with a dot until you open them, and the PDFs it only read are closed. The Agents list keeps each finished session with what it said, what it left you and what it closed, to reopen with a click.
- **A session that dies cleans up after itself.** If an AI app is closed or stops answering mid-job, its session is marked finished within seconds, its cursor goes away and its tabs are settled the same way. You can also end a session yourself from the Agents list.
- **Agents never take the keyboard or the window.** An agent's action does not move your caret, open a panel over what you are typing, or bring REDBEAM to the front. If an agent wants to turn pages or zoom in your PDF, the question waits in the Agents list, with a "!" in the title bar, until you choose to answer; nothing opens over your drawing, and you are never asked to settle things between two agents. "What's new" no longer opens over a window an AI app started.
- **Any number of sessions at once.** A PDF a session is working in stays loaded for as long as the session lives, however many there are. An agent can set a scale or add markups on sheets nobody has opened yet, and a save that cannot happen yet says why.
- **Agents close only their own tabs**, their tabs are not reopened next time you start REDBEAM, and an agent exporting a PDF has to say where the file goes, so no Save window appears on its behalf.
## 0.3.82 — 2026-11-25

### Product details no longer lost over a dash

- **Scope names with a dash, accent or curly quote now save correctly.** REDBEAM wrote characters like "—" or "é" into the takeoff it keeps in the PDF incorrectly. That made the takeoff unreadable on the next open, so REDBEAM rebuilt it from the markups and the scopes lost their product details (product, mark, finish, room, base or alternate, lengths).
- **Files already affected open with their details again.** REDBEAM now reads takeoffs that the older versions mangled, as long as the latest save still holds the details. Markup labels in Bluebeam show the dash correctly too.


## 0.3.80 — 2026-11-24

### AI apps keep going on long work

- **Long jobs from Claude and ChatGPT no longer time out.** A call used to give up after 20 or 60 seconds even while REDBEAM was still busy, so a big export or search on a 1,000-sheet set could fail halfway. REDBEAM now tells the AI app it is still working, and the call waits as long as the work takes.
- **Every page, markup and history entry.** Lists for AI apps stopped at 5,000 items, history at 2,000 events, the piece list at 5,000 runs and a batch of markups at 500. They now hand back everything, a page at a time.
- **Save a copy keeps numbering.** It used to give up after "name 20.pdf".
- **Auto-trace keeps every hole.** Tracing an area kept at most 16 column holes; it now keeps them all.
- **Search fixes.** The zoom readout keeps up while you zoom, the match count no longer shows early while a big set is still being read, and pressing Enter after changing the words runs the new search instead of stepping through the old matches.
- **Long sheet titles in full.** Sheet names were cut at 60 characters.


## 0.3.79 — 2026-11-24

### Big sets, everywhere

- **Nothing reads a big set whole any more.** Save a copy, an AI app's working copy, the marked-up PDF export, printing sheets, area cutouts, sheet sizes, importing a takeoff from another PDF and the estimate's drawing snapshots now read only the parts they need. A copy of a 2 GB set is made by copying the file and adding the takeoff to the end, so REDBEAM's memory does not grow with the set.


## 0.3.77 — 2026-11-24

### No more hidden ceilings

- **Search finds every match.** Search stopped at 100 sheets and showed "100+". It now lists every match: the first ones show at once and the rest fill in below while you look.
- **Undo goes all the way back.** Undo used to stop after 100 steps. It now goes back to the start of your session.
- **All your tabs come back.** REDBEAM reopened only 20 tabs at start, and Back and Forward remembered only 50 places. Both now keep everything.
- **Every bookmark and link.** Bookmarks stopped at 10,000 and links at 5,000 per sheet, which big sets can pass. All of them are read now.
- **Zoom in to 6400%.** The deepest zoom was 1000%.
- **Bigger requests from AI apps.** A request from Claude or ChatGPT could be at most 4 MB, so a big batch of markups failed. The limit is now 1 GB.


## 0.3.76 — 2026-11-24

### Takeoffs in big sets

- **Takeoffs in big sets load and save without reading the whole PDF.** In a set over 128 MB, REDBEAM now reads only the parts of the PDF that hold your takeoff when it opens, and a save adds just the new part to the end of the file. Drawing an area on a 2.5 GB, 1,800-sheet set and saving it wrote about 6 KB.
- **A save never lands on a changed file.** If the PDF was changed on disk while it was open, the save stops instead of writing over the other change.


## 0.3.75 — 2026-11-24

### AI apps: copies into folders, and searches with no limit

- **Working copies go in the folder you name.** An AI app asked to save a copy as `Red Beam Test\set.pdf` got a file called "Red Beam Test-set.pdf". The folder is now kept as a folder beside the open PDF, and made if it is not there. A full path works too.
- **Text search has no time limit.** Searching a 171-sheet set for one word stopped after 70 sheets, because a search was given 14 seconds. There is no limit now, on time or on the size of the set. The sheets are read in the background until the whole set is done, the AI app gets the matches found so far within a few seconds, and it asks for the rest from where it left off. REDBEAM stays usable while this runs.
- **Nothing is cut off.** Reading scales and the PDF's own markups across a whole set, and long lists of words, lines, markups and bookmarks, used to stop at a fixed count or time. They now hand back everything, a part at a time.
- **No empty answer while a PDF is still opening.** A search sent too early said it found nothing; it now says the document is still opening.


## 0.3.74 — 2026-11-24

### PDFs of any size

- **No size limit.** REDBEAM had a limit on how big a PDF could be. It's gone: a 2.5 GB, 1,800-sheet set opens, for you and for AI apps.
- **Big sets open without being loaded whole.** REDBEAM now reads only the parts of the PDF it needs from disk, so a large set shows its first sheet in seconds and uses far less memory. The search index reads sets the same way.


## 0.3.71 — 2026-11-24

### Big PDFs open

- **No more 256 MB limit.** REDBEAM refused any PDF over 256 MB, so large tender sets and specification books would not open, for you or for an AI app. PDFs up to 2 GB now open, and a 500 MB, 360-sheet set opens in a few seconds.
- **Less memory for big files.** The PDF is now read straight into the viewer instead of being held twice while it opens.


## 0.3.69 — 2026-11-24

### REDBEAM stays where you put it

- **No jumping to the front.** When an AI app connected while REDBEAM was busy, REDBEAM came forward over what you were working in, and out of the taskbar if it was minimized. It now stays put.
- **Closing tabs one after another.** An AI app closing several tabs quickly was told each had closed when only the first had. It's now told to wait while a tab finishes saving.


## 0.3.68 — 2026-11-24

### Warnings you can close

- **The "rebuilt from the markups" warning can be dismissed.** When another app has stripped REDBEAM's takeoff detail from a PDF, the Takeoff panel says what was rebuilt. It now has an X, and once closed it stays closed for that file.

## 0.3.67 — 2026-11-24

### No more pile of save-a-copy prompts

- **The saving prompt only comes up when you close the window.** 0.3.66 asked after 4 seconds whenever a save was slow, even while you or an AI app changed tabs. Now switching tabs just waits for the save, and the prompt only appears when you close the window and the save hasn't finished after 15 seconds.
- **Save a copy runs once at a time.** It now builds the copy in the background, so the window keeps responding. The button says "Saving a copy…" while it works, and extra clicks do nothing instead of opening another save window each.

## 0.3.66 — 2026-11-24

### Closing the window always does something

- **The X closes, or says why it can't yet.** Closing a window could do nothing at all, with no message, while its takeoff was being saved into the PDF. Now the window closes once the save lands, and if the save takes more than a few seconds REDBEAM asks: save a copy, leave without saving, or keep working.
- **Alt+F4 and the taskbar's Close too.** Every way of closing the window saves the takeoff first, then closes for certain.


## 0.3.65 — 2026-11-24

### Copy and paste markups between PDFs

- **Paste into another open PDF.** Select markups, press Ctrl+C, switch to another PDF's tab and press Ctrl+V. They land in the same place on the sheet, at their real size, so they measure the same.
- **Scopes come along.** A pasted markup goes into the scope with the same name in the other PDF. If that PDF doesn't have one, REDBEAM adds it with the same colour and product.
- **Copies don't stack.** Pasting again onto the same sheet places each copy a little further down and to the right.
- **Copy from the right-click menu.** Right-click a markup and choose Copy markup. Dimensions and callouts keep their text when pasted.


## 0.3.64 — 2026-11-24

### AI apps stay in one window

- **No extra windows.** When an AI app opened a PDF just as REDBEAM was starting, or opened two PDFs one after the other, each could land in a new window. They now open as tabs in the window that's already there.


## 0.3.63 — 2026-11-24

### AI apps can do a whole takeoff

- **Products say what they need.** An AI app can ask what a product needs (spacing, stock length, connector spacing and so on), with the exact field, unit and default for each. A scope that can't be counted yet names the fields to fill in, and a value written where nothing reads it is flagged.
- **Product type and pattern set by the app.** A new scope can be given its product type directly. The pattern's start point (a point, a corner, an edge, the centre or automatic) and its direction (for the scope, a sheet or one area) can be set and read back.
- **Reading the drawing.** Line reading can keep only lines inside a box, horizontal or vertical lines, or a length range, without duplicates. An app can also read a drawn pattern's spacing, member length, runs and rows, and trace the closed outline around a point.
- **Scales and sheet names.** The scales printed on each sheet are read with their positions and checked against the scale that's set, or against a written dimension. Pages that the bookmarks leave as plain numbers are named from their title blocks, and so are spec sections and addendum pages.
- **Addenda.** A sheet issued again later in the set is marked as replaced, sheets can be linked by hand, and scopes with takeoff on a replaced sheet are listed.
- **Drawing the takeoff.** Outlines can have true arcs and circles, many markups can go in at once as a single undo step, and a working copy can leave out other apps' markups. Cutouts are taken out of baffle, plank and panel patterns.
- **Output.** A piece list gives every run's pieces with their cut lengths (including pieces cut to fit), stock use and parts, and can be exported as a spreadsheet. Exports can be written to a chosen file. The PDF now keeps a history of who changed each markup and scope (a person or an AI app) and when.


### AI apps work more surely

- **A change is confirmed once it has happened.** When an AI app draws, deletes, rescopes or sets a scale, it is told the result after the change has landed, with the measure and any warning, such as no scope or no scale on the sheet.
- **The right sheet and the right file.** A change can name its sheet (by page or sheet number) and its PDF. It lands there, and is refused if a different PDF is showing.
- **Saving and undo.** An app can save the takeoff into the PDF and learn how it went, see whether everything is saved, and undo or redo.
- **More it can do.** Reshape or move a markup, copy markups to another sheet, draw a dimension, rotate sheets, bring scopes in from another PDF, accept imported markups, read the PDF's notes, links and bookmarks, close a tab, and read or change settings.
- **No stolen focus.** When an AI app opens a PDF, REDBEAM stays where it is instead of jumping in front of what you're working in.
- **Clearer tools.** Each action has its own tool with its own inputs, lists of markups and scopes come back with quantities and names, and errors say what would have worked.


## 0.3.62 — 2026-11-24

### A new estimate PDF, with a picture of every area

- **White paper that prints.** The estimate PDF is redesigned on white: a cover with the totals and a key plan of the takeoff, then the quantities, then the pictures.
- **A picture of every area, drawn from the sheet.** Each takeoff area gets its own snapshot, copied from the drawing itself rather than a screenshot, so it stays sharp when you zoom. The drawing is dimmed so the takeoff stands out: products inside the boundary are bold, and offcuts past it are faded.
- **One scale, so rooms compare.** Rooms print at one scale even when their sheets were drawn at different scales, and small rooms print together at one larger detail scale. Every picture names its scale.
- **Perimeter trim on the edge of the area.** Trim is drawn along each area's boundary with a tick at every joint, and the picture shows the same lengths the quantities count.
- **Long names fit.** When the estimate and the file share a name, the cover says it once, and a long file or sheet name wraps after its hyphens instead of running off the page.
- **Nothing left out quietly.** Takeoff on a sheet with no scale is listed as not measured, and a sheet the export can't read is noted.

### Perimeter trim counts more carefully

- **Each area is counted at its own sheet's scale.** A scope spread over sheets drawn at different scales could count a room's trim at twice or half its real length, depending on which sheet was open.
- **A curved wall is one run.** A bend of less than 20° keeps a length going, and a corner starts a new one, so round and curved rooms drawn with many short sides count fewer lengths.


## 0.3.60 — 2026-11-24

### Takeoff survives merging and rearranging pages in Bluebeam

- **Merged PDFs open with their takeoff.** A PDF with REDBEAM markups that was combined with another PDF in Bluebeam now opens with all of its takeoff, on the sheets where the markups are now. Before, REDBEAM said part of the takeoff could not be loaded and would only save a copy.
- **Each sheet carries its own takeoff.** Its markups, scale and scopes are saved on the sheet itself, so inserting, deleting, reordering or extracting pages in Bluebeam takes the takeoff along with the sheet.
- **Two marked-up PDFs become one takeoff.** Scopes with the same name are joined. Markups on sheets that were deleted are left out, and REDBEAM tells you how many.
- **Files from before this update recover too.** REDBEAM finds each of its markups on the page where it is now. The next save puts the file back in order.


## 0.3.58 — 2026-11-24

### AI apps can measure, and keep a client's file clean

- **Measure without drawing.** Claude or ChatGPT can measure a distance or an area between points at the sheet's scale, and read the drawing's own lines in a box with their lengths. Nothing is drawn or saved, so there's no more guessing sizes from screenshots.
- **Takeoff on a copy.** REDBEAM keeps takeoff inside the PDF. For a client's tender file, an AI app can now save a working copy beside it and do the takeoff there, leaving the original as it came.
- **Lighter close-ups.** Close-ups from AI apps are 1200 pixels wide by default instead of 2000, and the app can ask for more or less.


## 0.3.57 — 2026-11-24

### Imported Bluebeam markups wait for your yes

- **Bluebeam markups come in pending.** Areas and lengths brought in from the PDF are drawn dashed and count toward nothing until you accept them.
- **Accept by giving one a scope,** or with **Accept imported markups…** in the command palette, for the selected markups, the whole sheet or the whole PDF.
- A pending markup you leave alone stays exactly as Bluebeam saved it.


## 0.3.56 — 2026-11-24

### Bluebeam markups you can work with

- **Bluebeam areas and lengths are REDBEAM markups now.** When a PDF opens, its Bluebeam (or Acrobat) areas, rectangles, polylines and measured lines, cutouts included, become ordinary markups with no scope. Select, move, reshape or delete them like anything you drew, and give an area a scope to make it part of that takeoff.
- **Nothing is doubled or lost in Bluebeam.** A markup you leave alone stays exactly as Bluebeam saved it. One you change or give a scope is saved as REDBEAM's, in place of the original. One you delete is deleted from the PDF too.
- Clouds, arrows, text boxes and stamps stay Bluebeam's, drawn on the sheet as before.


## 0.3.55 — 2026-11-24

### Claude and ChatGPT can read your sheets closely

- **Hide markups to see the drawing.** New in the command palette: *Hide the PDF's own markups* (Bluebeam's or anyone's), *Hide REDBEAM markups*, and *Hide all markups*. Nothing in the file changes, and a bar at the top says while they're hidden, with a button to bring them back.
- **Sharp close-ups for AI apps.** Claude or ChatGPT can now ask REDBEAM for one part of a sheet rendered at high resolution, instead of cropping a blurry screenshot of the whole sheet.
- **AI apps can find where text is.** Searching for a tag like C-7 now tells the AI app where it sits on the sheet, so it can zoom to it or take a close-up of it.
- **AI apps know your sheet names.** They see each page as its sheet number and title, A4.0 FLOOR PLAN rather than "page 5", and can go to a sheet by its number.
- **AI apps can hide markups too**, for a clean look at the drawing, and the bar tells you when they have.


## 0.3.54 — 2026-11-24

### Pro mode is retired, and AI agents work in Light

- **Claude and ChatGPT stay in the PDF you have open.** When an AI app drives REDBEAM, it now reads and changes the takeoff of the PDF showing in the window, the same one you see, saved into that PDF. Before, it went looking for a project and switched the window back to the old Pro screens.
- **Pro is gone.** REDBEAM is a PDF viewer that does takeoffs, and nothing else: the Mode setting and the Light/Pro switch on the start screen are removed, and nothing (a click, a link or an AI app) can open a project any more. An old project folder still works the same way as before: open a PDF from it and its takeoff moves into that PDF.


## 0.3.53 — 2026-11-24

### Tools you can find and name

- **Toolbar buttons have labels.** Each tool now shows its name, beside the icon when there's room and in a small caption under it when there isn't. On a narrow window the page and zoom controls move up a row to make room. Only a very narrow drawing goes back to icons alone.
- **A Zoom button beside Pan and Select.** Drag a box around part of the sheet to fill the window with it. Z still does the same.
- **An Origin tool for the pattern's 0,0.** In takeoff, beside Direction: click an area's corner, an edge or a point inside it, and its panels or baffles start from there. It snaps to the corner or edge, and to the drawing's own lines. The right-click "Start the pattern here" still works.
- **Every tool shows its shortcut** when you hover over it. New keys: D for Dimension and O for Origin.
- **Darker text and icons in Light.** Body text, captions and icons are near-black now instead of grey.


## 0.3.52 — 2026-11-23

### A tidy-up pass over every screen

- **Settings scrolls with the mouse wheel again,** and so does any list whose rows you were pointing at. Since 0.3.22 the wheel did nothing over most of Settings.
- **Escape closes things.** Settings, the app menu, the dock's menus, the tab menu and the sheet right-click menu all ignored Escape.
- **The dock's ⋯ menu no longer opens empty** in a narrow window. It now holds Dimension, which the dock folds away at that width.
- **Thumbnails stay the size of their pictures** in a short set instead of stretching to fill the pane.
- **The dock wraps to two rows** in a narrow window instead of sliding one half under the other.
- **The palette shows your commands** when it opens, not a single suggestion in an empty box.
- **A PDF that cannot be opened says so** in plain words, instead of "FPDF_LoadMemDocument failed" over a list that said "Opening the drawing…" forever.
- **No more database talk.** Opening a file no longer flashes "browser store · in memory", and searching no longer shows a "Limited search… page_text_fts" note.
- **Smaller things:** the scope menu no longer heads itself "Estimate" for a single PDF, long scope details end in "…" instead of being cut, the new scope field's hint fits, and a few faint captions are easier to read.


## 0.3.51 — 2026-11-23

### Light theme

- **REDBEAM now comes in Light as well as Dark.** The sheet list, tabs, Takeoff panel, menus, Settings and the start screen all have a light version, built from Windows 11's own light colours.
- **Choose it in Settings › General › Theme:** *Match Windows* (the default, so it follows Light or Dark in Windows Settings), *Light* or *Dark*. It changes straight away, and the glass behind the panels follows it.
- **Buttons and highlights use your Windows accent colour** in both themes, in the darker shade Windows itself uses on a light background.


## 0.3.50 — 2026-11-23

### Readable on a PC set to Light

- **Fixed text you could barely read** in the sheet list, the tab strip and the Takeoff panel when Windows is set to Light. REDBEAM's window now stays dark whatever Windows' app mode is, so the see-through glass behind the panels is dark too and the text sits on the ground it was designed for.


## 0.3.49 — 2026-11-23

### Several PDFs open at once

- **Open more than one PDF in a window.** Each PDF gets a tab across the top, like Bluebeam. *Ctrl+O*, double-clicking a PDF in Explorer and dragging one onto REDBEAM all open it in a new tab instead of replacing the one you have open.
- **Each tab keeps its own takeoff,** saved into its own PDF. Switching tabs saves the one you leave, and closing a tab saves it first.
- **Keys:** *Ctrl+Tab* and *Ctrl+Shift+Tab* switch tabs, *Ctrl+W* closes one and *Ctrl+Shift+T* reopens the one you closed.
- **REDBEAM reopens your tabs** the next time it starts. A file that has moved since is left out.


## 0.3.48 — 2026-11-23

### Bookmarks

- **See the PDF's bookmarks the way it was written.** The Contents panel has a *Sheets | Bookmarks* switch when the PDF has bookmarks. *Bookmarks* shows every bookmark, nested and in order, with folders you can open and close, like Bluebeam's Bookmarks panel. Click one to go to its page, or search with *Find a bookmark*.
- **Act on bookmarks too.** *Ctrl+click* or *Shift+click* several, or right-click a folder, to rotate, print or set the scale of every sheet under them.
- REDBEAM remembers which view you last used.


## 0.3.47 — 2026-11-23

### Work on several sheets at once

- **Rotate, print or set the scale of a selection.** In the Contents list or the Thumbnails panel, *Ctrl+click* or *Shift+click* to pick several sheets, then right-click. Rotate them clockwise, counterclockwise or 180°, print them, or set one scale for all of them. Turns save into the PDF and the takeoff on each sheet turns with it.
- **Thumbnails can be selected.** Picked pages are highlighted, and a plain click still goes to that page.


## 0.3.46 — 2026-11-21

### Print

- **Print this sheet with *Ctrl+P*.** It opens the Windows print dialog, where you pick the printer, paper size and fit.
- **Print every sheet, or a range.** In the command prompt (*Ctrl+K*), "Print all sheets" prints the whole set and "Print sheets…" takes sheet numbers like *1-5, 8*, numbered as in the sheet list.
- **What prints is the PDF with your takeoff on it,** the same file "Save a copy" makes. Linework stays sharp at any paper size, and a sheet you turned prints turned.


## 0.3.45 — 2026-11-21

### Turn a sheet

- **Rotate a sheet.** A sheet that comes in sideways can be turned a quarter turn at a time, from the zoom menu or the command prompt (*Ctrl+K*, "Rotate sheet"). Everything you drew on it turns with it, so areas, runs and counts stay on what they were drawn over and every quantity stays the same.
- **The turn is saved in the PDF.** The sheet opens turned in Bluebeam and any other PDF viewer, with the takeoff on it.
- **Undo starts again from the turn.** Shapes from before it cannot be undone across it, and REDBEAM says so.
- **Sheets that were already turned in the PDF now line up.** Text selection, links, snapping and imported Bluebeam markups were all placed as if those sheets were upright.


## 0.3.44 — 2026-11-21

### Getting around a drawing set like any PDF viewer

- **Links in the PDF work.** Many sets have their detail bubbles and sheet numbers linked to their sheets. Clicking one now goes to that sheet; the pointer turns into a hand over a link. Web links in the PDF open in your browser.
- **Back and Forward.** After jumping to another sheet, *Alt+Left* takes you back to where you were, at the same zoom and spot, and *Alt+Right* goes forward again. The Back and Forward buttons on a mouse do the same, and both are in the command prompt.
- **Zoom to a box.** Press *Z* and drag a box around the part of the sheet you want to see; it fills the window. Click instead of dragging to zoom in on that spot. It is also in the zoom menu, and *Esc* cancels it.
- **Select and copy text.** The new *Text* tool (*T*) selects the words inside a box you drag. *Ctrl+C* copies them line by line, ready to paste into an email or an RFI. A scanned sheet has no text to select, and REDBEAM says so.


## 0.3.43 — 2026-11-20

### Finishing a shape is faster

- **Enter takes about a third of the work it did.** Finishing an area, run or count used to redraw the whole window six times in a row. It now redraws once, with the new shape, its quantities and the estimate totals all arriving together. On the 80 MB Scottsdale set with the processor slowed to a slow laptop's pace, the work behind each Enter fell from about 66 ms to about 25 ms, and the shape and totals appear about 20 ms sooner.
- **Undo and redo got the same treatment**, one redraw instead of three.
- **No more background redraws.** The window was quietly redrawing itself twice a second for a performance readout that is normally hidden. It now redraws only when something changes.

## 0.3.42 — 2026-11-20

### See what's new after an update

- **What's new opens after an update.** The first time REDBEAM starts on a new version, it shows what changed. If you skipped a few updates, it lists every release since the one you last saw, newest first.
- **Find it again any time.** Settings › About › *What's new*, or type "what's new" in the command prompt.
- A new install starts quietly; the notes appear from the next update on.

## 0.3.41 — 2026-11-20

### Let Claude and ChatGPT use REDBEAM

- **One click to add.** Settings › Claude and ChatGPT has *Add to Claude* and *Add to ChatGPT*. REDBEAM is its own connector (an MCP server), so there is nothing else to install: the button adds REDBEAM to the Claude desktop app (and to Claude Code, if you use it) or to the ChatGPT desktop app (Settings › MCP servers, shared with Codex). Restart Claude or ChatGPT afterwards. *Remove* takes it out again and leaves everything else in their settings alone.
- **What they can do.** Open a PDF, look at the sheet, read scopes and quantities, set the scale, create scopes and draw takeoff, and export, all in the window you are looking at. Their changes go on the undo stack like yours and are saved into the PDF the same way.
- **You stay in charge.** *Let AI apps use REDBEAM* switches it on and off, and nothing can connect while it is off. If REDBEAM is closed when Claude or ChatGPT asks for it, it opens.
- ChatGPT on the web cannot reach apps on your computer; use the ChatGPT desktop app.

## 0.3.40 — 2026-11-20

### A redrawn icon, and the same icon everywhere

- **A crisper icon.** The prism is now drawn rather than rendered: a faceted white crystal on a graphite tile, with white light going in and a red beam fanning out. It has soft gradients and gentle depth, in the style of a modern Mac app icon, and it stays clear in the taskbar at 16 px.
- **One icon throughout the app.** The title bar, the start screen, the command palette, Settings › About and the browser tab all show the icon. The red "RB" squares are gone.
- **A branded installer.** The installer shows the icon in its header and sidebar.

## 0.3.39 — 2026-11-20

### REDBEAM can be your PDF viewer

- **In Open with.** The installer registers REDBEAM for PDFs, so right-clicking a drawing in Explorer offers *Open with › REDBEAM*, and Windows lists it in Settings › Apps › Default apps. Bluebeam (or whatever opens PDFs now) stays the default until you choose otherwise.
- **Make it the default.** Windows makes you choose the default yourself, so REDBEAM takes you there: *Make default…* on the start screen, or Settings › About › Default PDF viewer, opens Default apps on REDBEAM's page. Settings says when REDBEAM is the default. *Not now* hides the start-screen offer for good.
- **One REDBEAM.** Opening a PDF while REDBEAM is running opens it in the running app instead of starting a second copy: the window already showing that file comes forward, a window on the start screen opens it, and otherwise it gets a new window.
- Uninstalling removes the registration; an update keeps it, so a default you chose is not reset.

## 0.3.38 — 2026-11-19

### A new app icon: a glass prism

- **REDBEAM has its own icon.** A clear glass prism turns a white beam into a red one, rendered in Blender with Cycles. It replaces the placeholder orange in the taskbar, Start menu, installer and window title.
- **Sharp at every size.** The taskbar and title-bar sizes (16 to 44 px) use a closer, simpler render with thicker beams, so the prism still reads as a prism at 16 px.

## 0.3.37 — 2026-11-19

### Every panel follows Windows 11's own rules

- **One type ramp, Windows' own.** Text is now only Caption 12, Body 14, Body Large 18, Subtitle 20 or Title 28. There were 19 different sizes, down to 10px; dense lists stay dense at Caption 12 rather than going smaller.
- **Quantities in the system face.** Figures were set in a monospace font; they are now Segoe UI Variable with even-width digits, so columns still line up and a number reads in the same voice as its label.
- **Corners, shadows and focus match Windows.** 4px corners on controls and 8px on cards and flyouts (there were 13 different radii), Fluent's flyout and dialog shadows, and the white-and-black focus ring everywhere, including the start screen, Settings and the palette.
- **The Takeoff panel, tidied.** Markup icons no longer run into their names; markup rows are a true 24px; the toggle is Windows' 40 × 20; By sheet / By kind uses the SelectorBar's small pill; InfoBars use Fluent's severity icons; section heads are Body Strong.
- **The breadcrumb keeps the scope visible.** A long set name used to push the scope off the end, cut mid-word. The path now shortens with an ellipsis and the current item stays whole.
- No uppercase or letter-spaced labels remain; group headings are sentence case.

## 0.3.36 — 2026-11-19

### The cutter is a one-shot cut into each markup

- **A cutout cuts and is gone.** Drawing one cuts a hole, trimmed to the
  edge, into every area it crosses. Each area keeps its own hole; nothing
  ties them together any more.
- **Moving an area moves only its own holes.** Before, moving one area of a
  cutout that spanned several dragged the shared cutout along and left a
  copy behind.
- **Remove a hole per markup.** Click inside it, or pick it under its area in
  the markups list, and press Delete; only that area changes.
- Each area still goes to Bluebeam as one area with its own cutouts.

## 0.3.35 — 2026-11-19

### Finishing a shape is quicker, and saves write only what changed

- **Finishing a shape is quicker.** Pressing Enter to finish an area, line or count used to search the takeoff three times and rebuild the panel's number formats on every redraw. It now searches once and reuses them: about 15–25% less work per finished shape on a large takeoff.
- **Saves write only the new bytes.** Each save into the PDF used to rewrite the whole 50–80 MB set on disk, which OneDrive then uploaded again. REDBEAM now adds only the takeoff update to the end of the file (usually a few kilobytes), after checking the file is still the one it last saved. If anything else changed it, the whole file is written as before.
- **Pan and zoom were measured** on an 80 MB set with the CPU slowed four times and stay at 60 frames a second, so they are unchanged.

## 0.3.34 — 2026-11-19

### Cutouts are part of the area they cut

- **The cutter cuts the area itself.** A cutout is no longer a separate
  markup: it cuts every area it crosses, and each area measures and draws as
  its outline less its cuts.
- **One cutout, however many areas it crosses.** Click it on the sheet or pick
  it in the markups list. Delete it and every area it cut is whole again;
  drag it and the cut moves in each of them.
- **Cutouts move with their area.** Moving an area takes its cuts along. If a
  cutout spans two areas and you move one, each keeps its own cut.
- **The same in Bluebeam.** Each area is saved as one Revu area with its
  cutouts and the net quantity, and the cuts come back as one cutout.
- Cutouts drawn as separate markups in earlier versions are folded into the
  areas they open when the drawing is opened. Ctrl+Z puts them back.

## 0.3.33 — 2026-11-19

### Takeoffs no longer stall while the PDF saves

- **Saving happens in the background.** A few seconds after each change, REDBEAM writes the takeoff into the PDF. On a 50–80 MB drawing set that froze the window for a quarter to half a second each time, in the middle of drawing. The PDF is now built on a background thread, so the sheet keeps responding while it saves.
- **The drawing is not read back from disk on every save.** REDBEAM keeps the copy it last saved instead of re-reading and re-checking the whole set each time. A file that changed on disk meanwhile (Bluebeam, OneDrive) is still noticed before anything is written, and the save then starts again from the file as it is now.
- **It waits for a pause.** The save into the PDF now waits until you stop clicking for a couple of seconds (and never holds a change for more than 30 seconds), instead of rewriting the set in a OneDrive folder between two clicks of a polygon.
- **Placing a point is cheaper.** Each click of an area or line no longer redraws the whole window, only the sheet.

## 0.3.32 — 2026-11-19

### A takeoff survives an app that drops REDBEAM's data

- **The takeoff is rebuilt from its markups.** Some apps keep the markups REDBEAM drew in a PDF and throw away the hidden data that said what they were. That file used to open with no takeoff and could only be saved as a copy. REDBEAM now reads its own markups back: each area with its cutouts, each run, each count, the scope it belongs to by name and colour, and each sheet's scale.
- **The next save puts the detail back** into the PDF, so the file is whole again.
- **What cannot come back is said.** Product details entered on a scope were only in the dropped data, so they need entering again, and a sheet whose scale the other app also removed needs its scale set again. A note in the warning bar says which applies.
- If even one markup cannot be read back, nothing is rebuilt and the file opens as before: untouched, with Save a copy.

## 0.3.31 — 2026-11-19

### The Takeoff panel follows where you are with a scope

- **A summary card on top.** Area, perimeter (or length, or count) and the parts list now sit together in one card at the top of the scope, always open.
- **Copy for your estimate.** The card's Copy button puts the summary on the clipboard as a two-column table, item on the left and number on the right, ready to paste into Excel.
- **Setup first, then markups.** A new scope opens with Setup. While you take off, and once you're done, Markups comes first and Setup folds to a one-line summary. Open or fold either one at any time.
- **Product is the first Setup field.** It used to be a small dropdown under the scope name.
- **Take off shows when it's on** for the scope you're looking at.

## 0.3.30 — 2026-11-19

### Two people's takeoffs no longer overwrite each other

- **A takeoff saved by someone else is not replaced.** If a PDF is open in two REDBEAM windows, or a synced copy comes in from a colleague, and the other side saves its takeoff first, REDBEAM used to save yours straight over theirs. It now notices the PDF carries a takeoff it has not seen and does not write.
- **You choose what happens to yours.** Ctrl+S, closing the file and closing the window all ask: save yours as a copy, or leave without saving and reopen the PDF to see theirs. A window that only looked at the file is not asked anything.
- Markups added in Bluebeam are not affected: they were already kept, and still are.

## 0.3.29 — 2026-11-19

### Start a PDF from another PDF's takeoff

- **Copy a takeoff from one drawing set to the next.** *Start from another PDF's takeoff…* in the command palette (Ctrl+K) brings another PDF's scopes and its markups into the file you have open. It is how last round's takeoff becomes this round's starting point.
- **Markups land on the matching sheets.** A markup goes to the sheet with the same number, when that sheet is the same size in both PDFs. Its scale comes with it where the open file has none for that sheet.
- **Nothing is guessed.** Markups whose sheet is missing, or was reissued at another size, are left behind and counted in the status line, so you know what to redraw.
- **Safe to repeat.** A scope the file already has by name is reused, and a markup that is already there is not added twice. The other PDF is only read.
- *Import scopes from another PDF…* is still there for bringing scopes without their markups.

## 0.3.28 — 2026-11-19

### REDBEAM is a PDF viewer that does takeoffs

- **Pro mode is parked.** REDBEAM now always opens PDFs and keeps each takeoff inside its file. The Light and Pro switch is gone from the start screen and from Settings. Nothing was removed from the app, and Pro will return once the PDF workflow is settled.
- **Coming from a project?** Open a PDF from the project's folder. Its takeoff moves from the project into the PDF as it opens, and the other PDFs are offered in one go (0.3.26).

## 0.3.27 — 2026-11-19

### Smooth pan and zoom again

- **No more freezes after a change.** Since 0.3.17 the takeoff is saved into the PDF a few seconds after every change. That save handed the whole PDF to the save step as a list of numbers, one per byte, so an 80 MB drawing set froze the window for several seconds each time and left pan and zoom stuttering afterwards. The PDF now goes across as plain bytes and the save takes a fraction of a second. It mattered most in Light mode, where the open PDF is often a full drawing set.

## 0.3.26 — 2026-11-19

### An older project's takeoff moves into its PDFs

REDBEAM now keeps a takeoff inside its PDF. A folder that was once a REDBEAM project still has its takeoff in a `redbeam.db` file beside the drawings, where a PDF opened on its own could not see it.

- **The PDF you open takes its takeoff with it.** When a PDF is opened from a folder (or a subfolder) of an older project, the scopes, markups and scales that project held for it are written into the PDF first, then the PDF opens with them.
- **The other PDFs are offered once.** If the project holds takeoff for other PDFs too, a note says how many and *Move them now* moves them all in one go. A PDF that is open in Bluebeam is skipped and tried again next time.
- **A PDF that is already ahead is left alone.** If a PDF's own takeoff was changed after the project last touched it, the PDF is the record and nothing is written over it.
- **Nothing is deleted.** Once every PDF has its takeoff, `redbeam.db` is moved into `.redbeam/superseded-…` in the same folder and is not looked at again. Until then it stays where it is.
- **Rounds become part of the scope name.** A project with more than one bidding round in use had scopes with the same name in each. In the PDF they arrive as "ACT-1 Ceiling (Bid 2)", so they can be told apart. A project with one round keeps its names as they are.
- **Scopes set up but never drawn in are kept.** They travel in the first PDF that is moved, which is the one being opened when it belongs to the project.

## 0.3.24 — 2026-11-19

### A Light takeoff is not lost on the way into its PDF

- **Saving waits for the PDF's own takeoff.** A file opens empty for a moment while its takeoff is read. A save in that moment, or after a read that failed, could write that emptiness over the takeoff. REDBEAM now saves into a PDF only once everything it carried is in the window.
- **A file REDBEAM cannot fully read is left alone.** A PDF saved by a newer REDBEAM, or by another app that dropped REDBEAM's takeoff detail, opens with a warning and is not saved over, so what it holds stays as it is. What you draw in it can be saved as a copy.
- **A refused save no longer closes the file.** If the PDF is open in Bluebeam or still syncing, closing the file, opening another or closing the window now asks: save a copy, try again, leave without saving, or keep working.
- **You can always save.** When the PDF itself cannot take the takeoff, *Save a copy…* writes the PDF with its scopes and markups wherever you choose. Ctrl+S offers it, the warning bar offers it, and *Save a copy with the takeoff…* is in the command palette at any time.
- **Every way of closing saves first.** Alt+F4, the taskbar, Windows shutting down and installing or restarting for an update used to skip the save that the window's own X button made.
- **Opening a PDF no longer rewrites it.** Reopening a file and paging through it counted as a change, so the whole takeoff was appended to the PDF again each time. A file is now written only when the takeoff changes.

## 0.3.23 — 2026-11-19

### Light mode: panel tabs in the title bar

- **The sidebar's tabs moved up.** In Light mode, Contents, Thumbnails and Search now sit in the title bar, in the spot to the right of the app logo where the project switcher used to be. The file's name was there before, but its tab already says it, so the sheet list starts one row higher. Pro mode is unchanged.

## 0.3.22 — 2026-11-19

### Sidebars stay put

- **No more bounce or scrolling past the end.** Scrolling the sheet list, the Takeoff panel, Settings, the command palette or any menu now stops dead at the top and bottom instead of rubber-banding, and the leftover scroll no longer carries on into the window behind it. A sideways trackpad swipe no longer tries to go "back" either. This is the same in Light and Pro.
- **No sideways scrolling in the panels.** A row a little too wide for its panel used to let the whole panel slide left and right. Panels now only scroll up and down; long names are cut off with "…" as before.

## 0.3.21 — 2026-11-19

### Takeoffs work in Light mode

- **Drawing an area no longer fails.** In Light mode, finishing an area, line, count or shape showed "could not create area: no project database is open". The takeoff was being sent to the project database, which Light never opens; it now stays with the PDF the way Light intends. Undo, redo, calibrating and deleting markups had the same fault and are fixed with it.
- **Undo stays in its own project.** With two Pro projects open in separate windows, Ctrl+Z in one could act on whichever project was opened last. Undo now always names the project it belongs to.

## 0.3.20 — 2026-11-19

### Keyboard and toolbar fixes

- **No more crosshair out of nowhere.** Pressing Ctrl+K to open the command palette also armed the Calibrate tool behind it, so the sheet showed a crosshair nobody chose. Ctrl+L, Ctrl+H and Ctrl+X did the same to other tools. Tool letters now only work on their own, without Ctrl, Alt or the Windows key (#29).
- **Arrow keys change sheets.** Left and Right step to the previous and next sheet, and so do PgUp and PgDn, which the ⋯ menu already listed but never did anything (#30).
- **Pan and Select stay on the toolbar.** On a narrow window one of them used to disappear whenever the other was in use. Both now show at every width (#31).

## 0.3.19 — 2026-11-18

### Light mode shows only what a single PDF needs

- **No project switcher.** The top-left of the window names the open PDF; it
  is no longer a drop-down of projects.
- **One file per window.** The "+" for opening another tab and *Pop out to
  context window* are gone. Open another PDF with Ctrl+O or *Open PDF…*.
- **No Files pane.** The left side is the PDF's Contents, Thumbnails and
  Search, and Search looks in this sheet or this document only.
- **The right panel is the file's Takeoff.** It opens straight on the file's
  scopes, with no list of estimates or bidding rounds to go back to, and the
  menu keeps *Save report* and *Save marked-up PDF* without Rename, Duplicate
  round or Delete round.
- **Settings and the command palette** leave out what only steers projects:
  reopening the last project, the recent-projects list, closing other tabs,
  and the round commands.
- **The start screen fills the window** (it stopped at its content before, in
  both modes).

## 0.3.18 — 2026-11-18

### Light mode: open a PDF, take off, and it saves into the file

- **REDBEAM now starts in Light mode.** The start screen opens PDFs instead of
  project folders, and lists the PDFs you opened recently. Open a drawing and
  take off straight away: scopes, markups, scales and counts are saved inside
  the PDF itself, and Bluebeam shows the markups with their scope and quantity.
  Nothing is kept anywhere else, so the file can be emailed, moved or put in
  another folder and the takeoff goes with it.
- **Saving.** The takeoff saves itself into the PDF a few seconds after each
  change, and again when you close it or open another one. Ctrl+S (*Save
  takeoff into this PDF* in the app menu) saves straight away.
- **Each PDF has its own scopes.** Scopes you make in a file are saved in that
  file even before anything is drawn with them.
- **Import scopes from another PDF.** For the next round of bidding, *Import
  scopes from another PDF…* in the app menu (or the palette) brings last
  round's scopes, with their colours and specifications, into the file you
  have open. Their markups stay behind, and a scope with a name the file
  already has is skipped.
- **Pro mode keeps projects.** Project folders, estimates and bidding rounds
  are all still there: switch to Pro at the bottom of the start screen, or in
  Settings › General › Mode.
- **Projects pick up changes made in Light mode.** When a drawing's PDF holds
  a newer takeoff than its project (someone changed it in Light mode), opening
  the drawing in Pro now takes the PDF's version instead of writing the older
  one back over it. Markups the PDF no longer has are deleted softly and can
  still be recovered.

## 0.3.17 — 2026-11-18

### No more Commit: takeoffs save themselves

- **Scopes save automatically.** The *Commit* button, *Commit again*, and the
  *Commit scope…* and *Commit every scope in the round* commands are gone.
  A moment after a scope's numbers change, REDBEAM records them on its own.
  One saved record is kept per scope per day, so the parts list still shows
  what each line *was* on an earlier day when it has moved since (for
  example "changed since 13 Nov").
- **The drawing's takeoff goes into the PDF as you work.** A few seconds after
  your last change, the open drawing's markups, scopes and quantities are
  saved into the PDF itself, so Bluebeam or a colleague on SharePoint sees
  them without you switching drawings or closing the project. A drawing
  that hasn't changed isn't rewritten. If the PDF can't be written (for
  example it's open and being saved in Bluebeam), REDBEAM says so once and
  tries again on your next change.

## 0.3.16 — 2026-11-18

### Markups survive the trip to Bluebeam and back

- **Cutouts reach Bluebeam as real cutouts.** An area's holes, and any separate
  cutout drawn over it, are now written into the drawing as Revu cutouts on
  that one area, so Bluebeam shows the net area and lets you edit the
  openings, instead of a separate "deduction" shape beside a gross area.
- **Changes made in Bluebeam come back.** Move, reshape or add and remove
  cutouts on a REDBEAM markup in Bluebeam, save, and REDBEAM picks the change
  up the next time the drawing is opened. Ctrl+Z undoes it. When the same
  markup was also changed in REDBEAM in the meantime, REDBEAM's version is
  kept and the status bar says so.

## 0.3.15 — 2026-11-17

### Menus open at full size again

- **The ⋯ menus show all their items.** The menus behind the ⋯ buttons in the
  estimates sidebar and the Export sheet, the right-click menu on an estimate
  round, and the right-click menu on a project on the start screen opened as a
  sliver a few pixels tall that had to be scrolled through. They now open to
  fit their items, and only scroll when they're taller than most of the window.

## 0.3.14 — 2026-11-17

### Change many markups at once, from the drawing or the list

- **Undo works after changing several markups together.** Moving, rescoping,
  deleting or pasting a group of markups and then pressing Ctrl+Z past it to
  an earlier edit of one of them was refused as "edited by someone else".
  Undo and redo now step through group changes like any other.
- **The scope's markup list can act on several markups.** Ctrl-click or
  Shift-click rows to select them (they're selected on the drawing too), or
  use *Select all*. Then *Move to* another scope, *Duplicate* or *Delete*
  them in one step. Plain click still goes to the markup.
- **Deleting or moving a markup from the list works on any sheet.** It used to
  do nothing, without a message, unless the markup was on the sheet you had
  open.
- **Duplicate on the drawing.** Ctrl+D, or *Duplicate* in the right-click
  menu, copies the selected markups in place, in their own scope, and selects
  the copies. One Ctrl+Z takes them all back.
- **Shift- or Ctrl-drag a selection box to add to the selection** instead of
  replacing it, so markups from two corners of a sheet can be picked together.
- **A change that can't be saved or undone says why** in the status bar
  instead of silently doing nothing.

## 0.3.13 — 2026-11-17

### A converted Bluebeam area is one shape with its holes

- **One area, holes and all.** 0.3.12 brought a Bluebeam area's cutouts in
  as separate cutout markups beside the area, so the outline and the
  openings did not form one shape. Now each converted area is a single
  REDBEAM area with its openings cut out of it, the way Revu keeps it. An
  opening wholly inside is a hole; one across the edge becomes a notch.
- **The hole is really a hole.** The fill leaves the opening clear, the
  selection outline includes it, clicking inside the opening doesn't pick
  the area, and moving or reshaping the area carries its holes along.
- **The numbers are net.** The markup list, the marked-up PDF export and the
  drawing's Bluebeam copy all show the area less its openings. Checked on the
  8 areas with cutouts in a Revu-saved set: each converts to one area whose
  square footage matches Bluebeam's.

## 0.3.12 — 2026-11-16

### Bluebeam areas keep their cutouts when converted

- **Converting a Bluebeam area brings its cutouts with it.** Revu stores an
  area's holes inside the same markup, which REDBEAM didn't read, so a
  converted area measured its whole outline. Now each cutout becomes a
  REDBEAM cutout in the same scope, and the area nets out to the same square
  footage Bluebeam shows. Checked on 8 areas with cutouts in a Revu-saved
  drawing set: every net area matched Bluebeam's to the hundredth.
- **The status bar says how many cutouts came across,** for example "3 PDF
  markups converted with 1 cutout".

## 0.3.11 — 2026-11-16

### Older projects carry their takeoffs into their drawings

- **Opening a project from before 0.3.7 updates its PDFs.** Those projects
  kept every takeoff only in the project database (redbeam.db), so Bluebeam
  showed bare sheets until each drawing had been opened and left in REDBEAM.
  Now, once the folder has been read, every drawing with takeoff in the
  database gets it saved into its PDF, the same way leaving a drawing does.
  The status bar says how many drawings were updated.
- **Nothing is taken out of redbeam.db.** The database stays the project's
  record and keeps everything; the PDF gets a copy. A drawing that cannot be
  written (open in Bluebeam, or changed while REDBEAM was reading it) is left
  exactly as it was and tried again the next time the project opens.
- **It happens once per drawing.** Drawings already done, drawings with no
  takeoff and files missing from the folder are not read again.

## 0.3.10 — 2026-11-15

### Right-click menus no longer get cut off

- **The menu stays on screen.** Right-clicking a markup, or the drawing
  itself, near the bottom or right edge of the sheet opened a menu whose
  lower rows were hidden past the edge. The menu now slides back inside the
  drawing area, the way the toolbar menus already did.

## 0.3.9 — 2026-11-14

### Count the panels and planks cut for devices

- **Factory-cut count on the Parts page.** A scope with devices in it now
  shows *Factory-cut for devices* under its parts: how many of its panels or
  planks have a light, diffuser or sprinkler in them. They are already in the
  part count above it; this says how many are a different order line.
- **In the estimate export too.** The CSV, the pasted table, the PDF and the
  report each carry the same line, with its confidence. It never adds to a
  total.
- A device that falls in the reveal between two planks is named rather than
  dropped, and a plank scope with no face width says so instead of showing 0.

## 0.3.8 — 2026-11-13

### See which panels and planks a device is cut into

- **Mark a count scope as a device.** A custom-assembly count scope has a new
  *Device* setting. Set it to *yes, through the ceiling* for lights,
  diffusers, sprinklers and anything else mounted through the product.
- **The pieces they land in are cross-hatched.** With the layout showing, every
  panel or plank that has a device in it is cross-hatched, because it is cut at
  the factory. A device on a seam marks both pieces. A device in the reveal
  between planks marks neither. A plank or baffle scope needs its face width
  set before a device can be placed in it.
- Counts of these pieces on the Parts page and in the estimate export come
  next. No quantity changes in this release.

## 0.3.7 — 2026-11-12

### Takeoffs travel inside the drawing, and Bluebeam can read them

- **Bluebeam shows REDBEAM's markups natively.** When you leave a drawing,
  close it or close the project, REDBEAM saves its takeoff into the PDF. Revu
  shows each area and length as its own measurement markup, with the scope as
  its subject and label, the net quantity in its comments ("2,211.84 sf",
  "115.20 ft"), and the sheet's scale ("1 in = 8 ft"). Deductions show as plain
  outlines. Bluebeam sees the scope label and the quantity, nothing else.
- **The detail stays REDBEAM's.** Layouts, counts and scope specifications ride
  along inside the PDF where only REDBEAM reads them. Open the drawing in
  another job folder and its takeoff comes in with it, as long as that project
  has nothing on the drawing yet. redbeam.db is still the record.
- **Bluebeam edits are kept.** Markups someone adds in Revu stay when REDBEAM
  saves again, and so does REDBEAM's own data when Revu saves. Checked by
  saving in Revu 21 and reopening on both sides. If a REDBEAM markup was moved
  in Bluebeam, that version is left as Bluebeam saved it.
- **Safe to write.** REDBEAM appends to the file rather than rewriting it,
  writes nothing when the takeoff has not changed, and does not write at all
  if the file changed on disk after REDBEAM read it, for example because it is
  open and saved in Bluebeam. The status line says when that happens.
- **Save takeoff into this drawing** in the command palette does it on demand.

## 0.3.6 — 2026-11-12

### New job folders index faster

- **The folder scan uses every core.** Opening a folder reads every PDF once to
  recognise it later if it is renamed or moved. That read ran one file at a
  time with a slow checksum, so a few gigabytes of drawings kept a new project
  empty for tens of seconds. It now runs on all cores with the processor's
  built-in SHA instructions: a 1 GB test folder went from 5.0s to 0.6s.
- **Search indexing writes in groups.** Each sheet's text was saved as six
  separate disk commits, which in a SharePoint-synced job folder cost more than
  reading the text did. Sheets are now saved sixteen at a time, and a new
  folder's document list is saved in one go.

## 0.3.5 — 2026-11-12

### A job is one redbeam.db that syncs through SharePoint

- **redbeam.db now holds the whole project, always.** REDBEAM kept a job's
  data in `redbeam.db-wal` and `redbeam.db-shm` beside the database and never
  folded it back, so `redbeam.db` stayed a 4 KB empty file. When a job folder
  synced through SharePoint, was copied, or opened on another PC without those
  side files, REDBEAM found an empty database and started the project over.
  Every save now goes straight into `redbeam.db`, with no side files left
  beside it, so syncing the one file carries the whole job.
- **Older projects are repaired on open.** A project whose data is still in
  its `-wal` has it written into `redbeam.db`, and the side files removed, the
  first time 0.3.5 opens it.

## 0.3.4 — 2026-10-16

### Patterns start at a corner by default

- **Every area starts at its top-left corner** unless you start it somewhere
  else. The first baffle, plank or panel sits on the area's own corner. Before,
  an area you had not started by hand began from the middle of its bounding
  box. This changes totals for those areas.
- **Pick the corner in Settings.** *Start each area's pattern at its* offers
  each of the four corners, or *automatic* for the old start (the shared sheet
  grid for panels, the fewest pieces for runs).
- **Start the pattern at the nearest corner.** A new item in an area's
  right-click menu takes whichever of its corners the click is closest to,
  however far into the area you clicked. *Start the pattern here* still places
  it at the click.

## 0.3.3 — 2026-10-16

### Pattern origin starts at the product's corner

- **The first baffle or plank starts at the origin, not on it.** A placed
  origin used to be the CENTRELINE of the first run, so a baffle started at
  an area's corner hung half its width past the wall. The run grid now moves
  half the profile or plank width into the area, so the first item's edge
  sits on the origin. Panels and cassettes already put a cell corner there.
- **Start the pattern here snaps.** Right-clicking within a few pixels of an
  area's corner lands exactly on that corner; near an edge, exactly on the
  edge. An origin on the boundary counts as inside its area.
- **Zoom goes to 1000%** (was 800%), for picking a corner on a 1/8" plan.

## 0.3.2 — 2026-10-16

### Report a bug

- **From Settings or the prompt.** Settings has *Report a bug* in its header
  and as the first row of About. In the prompt, *Report a bug…* asks what
  kind and then for one sentence, and Enter sends it without leaving the
  prompt; Shift+Enter, or *Report a bug with a picture…*, opens the form.
- **The form** is one small card over the drawing: five kinds (something
  broke, a quantity is wrong, something looks wrong, it is slow, something
  else), what happened in a sentence, optional details, and a picture —
  *Capture the drawing* in one click, or paste or drop a screenshot.
- **What goes with it is shown, not described**: the version and the
  machine as chips, and the exact "where you were" line (project · drawing ·
  sheet) with a tick to leave it out. Nothing else about the project is sent.
- **Nothing is lost.** A report that cannot be sent keeps every word in the
  card, says why, and offers to copy it instead. Closing the card keeps the
  draft for next time.
- Reports go to the update channel's Worker, which keeps each one in R2, and
  a workflow opens a GitHub issue for each, labelled *bug report*. The issue
  has what was typed and the build; the picture, the project and the name
  stay private. See `docs/UPDATES.md`.

### Release path

- The publish job laid the installers out with a one-argument `Join-Path`,
  which throws; no workflow publish had got past that step. Fixed.
- CI runs `npm run verify` on every pull request, and the Worker deploys
  from Actions when it changes.

## 0.3.0 — 2026-09-18

The control surface, the surfaces Aaron approved from boards, Windows'
materials, and the parts list as an estimator orders it. Everything visible
in this release was drawn first and built to the drawing; the boards are in
`docs/design/`.

### The parts list, and what each product orders

- **A part is a thing you buy.** One line per part with its size as a chip;
  the full/cut breakdown, ordered length and offcut are a detail line
  beneath it, never parts of their own. A run product's installed length is
  an *Installed* tile, not an order line. Rails, connectors, end caps, joiners
  and trim are an Accessories group. A custom assembly has no Parts section.
  Confidence is one chip on the header, not a note on every line.
- **The tiles show only what the scope measures.** No tile reads "—".
- **What each product orders**, in Aaron's words: panels — panels and trim;
  planks — planks, carrier rails and trim; baffles — baffles, suspension
  rails, connectors, joiners, end caps; cassettes — cassettes, baffles, end
  caps. Panels never had trim; baffles could never report a rail; planks
  listed connectors and joiners nobody buys. All three corrected.
- **Trim is cut per edge.** Every edge of every area — cutouts included —
  rounds up to whole sticks on its own. The whole-perimeter division is gone.
- **A rail is a laid run.** Perpendicular to the baffle at each connector
  line, cut from rail stock with its own offcut. The area-over-pitch-over-
  length estimate is gone; without a rail length there are no rails.
- **A plank's connector spacing** is its Conn. Max, else its rail spacing,
  else its stock length — several rails can cross one plank.
- **A cassette is a module**: Cassette W by the baffle length, laid whole by
  the panel engine, so partial coverage costs a whole module. Baffles are
  cassettes times the baffles each holds; two end caps per baffle; backer
  rails and their connections are inside the module.

### The dock

- Two floating surfaces instead of four: what you are doing (read tools,
  the scope, Take off or the tools and Done) and where you are (sheet, zoom,
  scale). Reassessed against Fluent's CommandBar.
- Four density tiers of drawing width. Labels on the tools at Spacious;
  every tier sheds into that surface's "…" — a command is never unreachable,
  and the dock never wraps.
- The tool in hand is a fill with its glyph in the accent, not a navigation
  pill. Done takes the slot Take off held. The scope pill names its state —
  no round, add a scope, choose a scope — and with no drawing the read tools
  and Take off are disabled in place. A pinned calibration dims the work
  surface.
- Picking a scope in the dock opens it in the sidebar.

### Windows' materials

- **Mica shows through** the title bar and both sidebars. The window was
  transparent and the panes painted nothing, and still the chrome was a warm
  grey: the vendored design system painted `html` underneath. Fixed.
- Every transient surface — menus, flyouts, the switcher, the search chooser,
  the prompt's flyouts, the dock, toasts — is acrylic: a tint, a 40px blur, a
  grain.
- Hover, selected, raised and divider fills are Fluent's alpha whites, so a
  selected row is the surface lifted, not a grey box on the wallpaper.
- The accent is the Windows accent, on every accent-coloured thing. It read
  as Windows' default blue on machines with another accent because the same
  vendored block shadowed the stamped value. Fixed, and re-read on focus.

### The surfaces built to approved boards

- **The estimates sidebar**, rebuilt: round list, a one-page scope with
  Parts first, Setup and Markups beneath, and the InfoBar that says what the
  number needs.
- **The start window**: a filterable list of recent projects with pin, inline
  rename, locate for a moved folder and a context menu; "Open a project
  folder" is the primary card. **A drawing opens for viewing without a
  project**: the first markup action asks for the drawing's project folder
  before it does anything.
- **The project switcher** is a flyout: the current project with rename,
  reveal and context window, a filterable recent list, Open another and
  Start page.
- **Search highlights ask which scope first.** A highlight is a markup and
  a markup belongs to a scope; with none chosen, Highlight opens the chooser
  instead of landing in whatever scope was last active. Hits are grouped by
  sheet, the open drawing first.
- **Settings** is one centred page of cards with an On/Off word, a Reset
  glyph and an About that says where the accent came from.
- **The prompt** reads as a Raycast: one field, grouped results, the action
  bar, and the no-scale warning names its sheet.
- **One icon dictionary**: Fluent's families, Regular at rest and Filled
  when current, across the rail, the dock and the sidebar.
- Contents and Thumbnails are greyed until a drawing is open; opening a
  drawing switches the rail to Contents.

### The control surface (2026-09-11 plan, all seven phases)

- The prompt does the thing, in the prompt, and asks rather than assumes.
- Lengths read as an estimator writes them: `7′ 2 7/8″`, not 7.239583.
- Layout drawing on the sheet; the PDF's own markups as objects; a trace of
  the region; the app icon; recent projects with settings.

### Bug review of 2026-09-10 (Kenneth's 24 items, five phases)

- Cutouts clip to the areas they open. Fit sheet, search hits across
  documents, the start screen on launch. Drawing and selection: a Select tool
  for marquee selection, and the tools stay off the keyboard's text fields.
  Setup and quantities, project and search, and the PDF's foreign markups.

### Tooling

- A DevTools driver that refuses to drive anything but REDBEAM. A shell
  harness that reaches every surface, including the highlight gate, without
  a real project. Dead stylesheet rules pruned by a script that reads the
  components.

## 0.2.1 — 2026-09-08

What the live test of the installed 0.2.0 build on the Barclays set found
(`docs/AUDIT-2026-09-04.md`, "Live test"), fixed.

- Opening a folder inside a project through the bridge created a second
  `redbeam.db` in it: the bridge's open now goes through the same project
  resolution as the picker.
- The palette's field refocuses on every step change (a configure chain had
  left it unfocused), and Escape cancels the palette outright.
- "This sheet has no scale" no longer shows while no sheet is open.
- Indexing progress is determinate: a ring behind the collapsed Search tab,
  the count and a foot bar on the expanded tab, and a bar with the numbers in
  the Search pane's footer. No spinner over the expanded tab.
- A round's scope rows and totals no longer read 0 after a reopen until a
  sheet is visited: the project's markups are loaded as soon as the store is
  open, and the counts come from the project rather than the open page.
- Switching or closing a project releases its database once the last window
  on it has let go (`db_close`), so its files can be moved or removed while
  the app is still running.

## 0.2.0 — 2026-09-04

The shell brought to WinUI 3, a command palette that can drive the whole
application, and two bug lists fixed the same day. Design register:
`docs/FLUENT-GAPS.md`; functionality audit: `docs/AUDIT-2026-09-04.md`.

### Shell and materials

- WinUI 3 system fills for every warning, note and toast (Caution, Critical,
  Success, Attention), in-app acrylic flyouts with the surface stroke, the
  3×16 selection pill on every selected row and tab, the black-and-white
  focus pair, Compact row heights (24 / 36), 28px menu items at Body 14, the
  40×20 toggle switch, and the Windows accent on the primary actions.
- Fluent UI System Icons throughout, chosen per role size; Lucide removed.
- Sentence-case headers everywhere a mono-caps kicker used to be.
- Thumbnails in three columns at the pane's width.
- Below the 960px window minimum the layout degrades instead of collapsing:
  the fallback grid has the right number of tracks, the wrapped command bar
  no longer slides under the sidebar, and a sheet row never rides its badge
  over the sheet number.

### The estimates pane

- The scope pane rebuilt: the scope band, two headline measures with one
  status line (nothing measured, needs setup, blocked, uncommitted, committed
  and what changed since), then Parts / Setup / Markups as a selector bar,
  with Duplicate and Remove in the foot.
- There is no separate bill of materials at the estimate root. A scope's
  parts and quantities are its Parts page; the round's exports (report, bill
  as TSV, marked-up PDF) live in the round's header menu beside Rename,
  Duplicate and Delete. The round's scope list shows one total per scope.
- Estimate export: a branded PDF with per-scope quantities and sheet
  pictures, CSV or TSV, through a native Save As dialog, from an edit sheet
  that shows what will be written.

### Settings

- A full-screen NavigationView: a pane with back, title, "Find a setting",
  one item per category with its count, About as the footer item; a content
  layer with the breadcrumb title, Reset all only while something is
  changed, rejected values as a dismissable InfoBar, families as expanders,
  rows as 68px settings cards with the On/Off word beside the switch, and an
  About page with version, update, diagnostics and third-party notices.

### The command palette

- Prefixes: `>` commands, `#` sheets, `:` page number, `@` scopes and what
  can be done to one, `/` documents, `=` settings, `~` projects, `?` lists
  them. Recents lead an untyped palette; every group says its prefix.
- Argument steps in the same field: what has been chosen sits as chips,
  Backspace on an empty field goes back, Tab advances without running, a
  text step states its rule and says when it is met.
- Toggles flip and stay (Ctrl+Enter closes). Shift+Enter opens a document in
  a context window. A row that cannot run stays listed and says why.
- Refusals keep the palette open with the store's reason and the nearest
  thing that works. Nothing destructive confirms with a dialog: deleting a
  round is refused while it holds markups (Duplicate is offered instead);
  removing a scope archives it and says its markups come back on restore.
- A miss says so in quotes and offers full-text search across every sheet.
- Every verb: zoom presets, next and previous sheet, close tab, every pane,
  close project, undo and redo with their labels; calibrate, set scale for
  this sheet, every sheet or a series of sheets; draw or remove a scale
  region; new, rename, duplicate and delete round; save report, copy bill,
  marked-up PDF; add, configure, rename, product, counts, duplicate, archive
  and restore scope, with the scope picked when none is open; take off in a
  scope, leave takeoff, every tool, direction; commit one scope or all; move
  or delete the selected markup; every setting as a switch; reset all.
- Aliases on every command and tool ("hand" finds Pan, "hole" finds Cutout);
  a whole-word alias hit ranks above a fuzzy title hit.

### Fixed

- Opening a drawing as a project and then its parent no longer breaks both
  windows: the core keeps one SQLite connection per project, undo is per
  project, and a folder inside a project resolves to the outermost
  `redbeam.db`. Nested `.redbeam` folders are skipped at any depth.
- A project opens on the Files pane rather than the first document; a
  remembered sheet still reopens.
- The wheel scrolls the sheet; Space or the middle button pans; pinch zooms
  either way. The setting says so.
- The Files pane is a nested, foldable folder tree.
- Page text is indexed for the whole project as soon as the folder is read;
  the Search tab wears a ring and says how far it has got.
- Calibrate, direction and scale region refuse a third point.
- The Estimates breadcrumb reaches the list; the dock's scope popover lets a
  round unfold in place and shows product and markup count per scope.
- Project paths, tree rows, menus, tabs and estimate rows truncate with an
  ellipsis instead of wrapping.
- The thumbnail grid's rules matched nothing after the sidebar merge; the
  drawing no longer shows through Settings; unit selects are readable.

### Removed

- `BomView` and the estimate-root bill; `fileFilter` folder grouping,
  superseded by the tree; `lucide-react`.

## 0.1.0 — 2026-09-04

First Windows release: the Fluent shell with Mica behind chrome that paints
nothing, the system accent, one sidebar with a compact collapsed form, one
acrylic command bar that sheds controls as the window narrows, and a takeoff
that blocks a quantity rather than approximating it on an uncalibrated sheet.
