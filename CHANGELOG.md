# Changelog

All notable changes to FlowSketch Studio, newest first. The same list appears in the app under Help ▸ What's new.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/). Each version has up to three groups: **Added** for new features, **Changed** for changes to existing behaviour, and **Fixed** for bug fixes.

## [Unreleased]

### Added
- **Step through the play order from the keyboard.** With Show play order on arrows on, click a box to focus it (it gets a halo), then N moves to the next step and P to the previous one. Esc clears the focus.
- **Play-order sheet as an Excel workbook.** Export ▸ Play-order sheet (.xlsx) writes this page's arrows as a workbook, with a bold header, the header row frozen, and the step numbers stored as text, so 1.10 stays 1.10. Animation ▸ Import play order from a sheet… reads the workbook back as well as CSV files.

### Changed
- **A focused play-order box selects its arrow.** Clicking a step box, or stepping with N and P, selects that arrow so the Inspector shows it (with the Select tool).
- **Play-order boxes take numbers only.** A step box accepts digits and a period; N and P step through the order instead of typing, and stepping centres the canvas on the focused pill.
- **Play-order sheets import from other spreadsheets.** Animation ▸ Import play order from a sheet… now reads sheets saved with semicolons (Excel in many European languages) and tab-separated text copied out of a spreadsheet, as well as commas.

### Fixed
- **Play-order boxes no longer pile up.** With Show play order on arrows on, each F and B box finds a free spot along its arrow, and clicking a box brings it to the front.
- **Arrows no longer cut across an arrowhead when the layout routes them.** Auto-layout and Fit to page now prefer a route that goes round another arrow's head, so a line jump is never needed right at a tip.

## [0.2.6] - 2026-12-04

### Added
- **Add to or remove from a container.** Right-click an object to add it to a container its box touches or lies partly in (where containers are nested, only the topmost one is offered), or to remove it from the container it sits in. Adding grows the container to hold it, and the object stays where it is.

## [0.2.5] - 2026-12-04

### Added
- **Clean up layout.** Arrange ▸ Clean up layout (also in the canvas right-click menu) tidies the whole page in one step, without re-laying it out. Overlapping shapes move apart, arrows that run through a shape are routed around it, and arrow labels move to clear spots. Shapes that don't overlap keep their places, and undo takes it all back.
- **Fit to page.** Arrange ▸ Auto-layout diagram now has Fit to landscape (16:9), Fit to portrait (9:16) and Fit to square (1:1). The diagram is folded into bands so it comes out close to that shape, with the start of the flow at the top or left. A container's contents are folded too, where that leaves fewer crossing arrows.

### Fixed
- **The pointer shows a wait cursor while a layout command runs.** Auto-layout, Route arrows around shapes, Spread out and Tidy arrow labels change the pointer to a wait icon until they finish, so a long layout no longer looks like a freeze.
- **Auto-layout routes arrows around container titles**, so no arrow runs through a container's title.
- **Auto-layout no longer distorts arrows.** After Arrange ▸ Auto-layout, the arrows that touch the moved shapes are routed again around them, instead of keeping their old bends and running across the diagram. Arrow labels move to clear spots. Locked arrows keep their bends.
- **Auto-layout starts the flow at its first step.** The start of the play order sits at the top (top to bottom) or on the left (left to right), even when that shape comes last in the file.
- **Auto-layout leaves more room.** Ranks and neighbouring shapes are spaced further apart, so arrows and their labels no longer crowd the boxes.

## [0.2.4] - 2026-12-04

### Changed
- **Response steps swap like request steps.** Typing a response step that exactly one other arrow uses swaps the two responses. A swap is refused if it would put a response before its request.
- **Enter on a text box puts the cursor at the end**, so you can add to the text without selecting it all first.

## [0.2.3] - 2026-12-04

### Fixed
- **Exported HTML players** place replies the same way the editor does (right after their request).

## [0.2.2] - 2026-12-04

### Changed
- **Replies go right after their request.** A round trip's response now plays in the first free sub-step after its request (such as 4.1), no matter what other arrows arrive at the shape it answers from. The check for replies placed too early is gone.

## [0.2.1] - 2026-12-04

### Changed
- **Text boxes resize in height and width.** Every handle works: the top and bottom handles change the height, the side handles the width, and the corners both. A height snaps to the text's own height when it's close to it, and a text box can't be shorter than its text. Corner drags no longer change the font size.
- **Swap two arrows' steps by typing.** Typing a request step that exactly one other arrow in the play order already uses swaps the two arrows' steps (5 and 8 trade places, nothing else moves). Typing into an empty step, or a step several arrows share, works as before.

### Fixed
- **Text boxes keep their width.** Editing a text box no longer stretches it to one long line: it keeps the width you gave it and its height follows the wrapped text. Text boxes resize by their width only, like arrow labels.

## [0.2.0] - 2026-11-30

### Added
- **Check animation** (Animation ▸ Check animation…) looks at the play order and the arrows' animation on the page and lists what is wrong: an arrow in the order whose animation is off, an arrow that plays before the arrow leading into it, animated arrows outside the order (they loop on their own), a label number that disagrees with the order, an empty step, and a loop that is too short or too long. Each problem has its own **Fix** button. **Fix all** closes empty steps and fits the loop to the play order, in one undo step; the other fixes change what plays or a label, so they stay one at a time. Claude can run the same check and fix problems itself.
- **Play order in the Inspector:** an arrow's step (and its response, for a round trip) can be typed in the new Play order section. Moving a step makes room for it, or closes the gap it leaves, and the labels that showed the old number show the new one. Tick **In the play order** to put an arrow in or out (the context menu has the same item).
- **Response step:** a round trip can have its response given a step of its own in the Inspector (**Add a response step**). The request lights up in its step, out in the highlight colour, and the response lights up in its own step, back in the return colour. The arrowhead stays at the target. A round trip without a response step still plays out and back in one step.
- **Hover note:** pointing at an arrow shows where it is in the play order (for example "F: 3; B: 18", or "Not in the play order").
- **Response steps wait for what arrives at the shape they answer from.** A round trip's response goes right after its request in a sub-step (such as 4.1), and after any arrows that arrive at the shape it answers from, the way a request follows the arrow that leads into it. Check animation flags a response that plays too early, and its fix moves it.
- **Play-order cheatsheet:** Export ▸ Play-order cheatsheet (.csv) lists this page's arrows, one row each (reference, the two ends, label, request and response steps). Animation ▸ Import play order from a sheet… sets the steps back from an edited copy, matched by each arrow's reference, so labels can change in the sheet. If a row can't be applied (an unknown reference, a response before its request, a locked arrow), nothing changes and the message says which line.
- Opening a file saved before this version converts its play order once and says what changed: how many arrows were numbered, how many step numbers were taken out of labels, and anything to check.

### Changed
- **Arrowheads and animation direction are separate.** A round trip is set by the arrow's direction, not by its arrowheads: the Response step appears for round trips only, and putting an arrow in the play order no longer changes its direction. Check animation notes a round trip with an arrowhead at one end only, and can add the missing one.
- **The loop follows the play order automatically.** It is fitted every time the diagram changes and when a file opens, so Fit the loop is no longer needed. A loop length set by hand is replaced the next time the diagram changes while it has a play order.
- **Labels are just text.** Typing a number at the start of an arrow's label no longer changes the play order, and deleting an arrow closes the gap in the order without touching the other labels. The order is set with the step fields in the Inspector, Set play order, or Check animation.
- **Mermaid:** step numbers at the start of arrow labels (`1. ask`, `4a. up`) still set the order when a diagram is inserted, and come out of the label text. Exported Mermaid writes each arrow's step into its label, so importing it again keeps the order. A sequence diagram plays its messages in the order the text gives them.
- **Each arrow keeps its own place in the play order.** The order is stored as a step number on each arrow (shown in Set play order and the Inspector), instead of hidden timing values that were read back from the numbers at the start of labels.
- An arrow that isn't in the play order keeps its own animation and loops on its own while the order plays. Before, it waited until the order had finished.
- **A new animated arrow joins the play order** after the arrow that leads into it, when the page already has a play order (on a page without one, arrows animate together as before). Copies join too. Turning an arrow's animation off takes it out of the order, keeping its step, and turning it back on returns it there. Changing the play order refits the loop to it.
- The Review panel no longer lists play-order problems; they are in Check animation.
- **Removed:** Animation ▸ Play in label order, Play in label order on every page, Renumber step labels, and the "Keep arrow step numbers in sequence" preference, now that labels don't set the order.

### Fixed
- **Round trips keep both ways in the play order.** Opening a file saved before response steps existed gives each round-trip arrow its response step, so it plays out and back in the playlist as well as on the canvas.

## [0.1.59] - 2026-11-25

### Added
- **Spread out** (Arrange menu and the canvas right-click menu): gives a crowded page 25 % more room between everything. Shapes keep their sizes, grouped items move together, containers grow round their contents and keep their colours, and the arrows and their labels are tidied afterwards. One undo step.
- **Improve the look handles busy diagrams:** Claude can now spread a crowded page out (the diagram may get bigger) and shorten long arrow labels. An arrow keeps its step number and a few essential words ("17. Entra OBO token exchange"), and the full text moves to a small numbered **callout** text box placed in free space near the arrow (it is also kept as the arrow's hover note). Labels and callouts are placed clear of shapes, other labels and lines. The layout score now counts long arrow labels, and shapes closer than 30 px as cramped.

### Fixed
- **Containers keep their colours when Claude edits the page.** Claude now sees each container's colours, is told never to remove and re-create a container to move or resize it, and a container it does remove and add back with the same title gets its colours back.

## [0.1.58] - 2026-11-25

### Added
- **Improve the look (AI):** AI ▸ **Improve the look…** asks Claude to tidy the layout of the page without changing what it says: line up rows and columns, even out the spacing, give similar shapes the same size, move apart shapes that overlap or crowd each other, and route arrows around shapes. The request is filled in for you and can be changed (for example "give all databases the same colour").
- **Layout score:** FlowSketch works out a tidiness score from 0 to 100 (arrow crossings, overlapping shapes, arrows through shapes, labels in the way, items outside their container, shapes nearly but not quite lined up, shapes crowding each other). The panel shows it before you run and as **before → after** once Claude is done. Claude checks it after each group of changes and keeps only those that help, so the result is judged by the editor's own numbers, not only by Claude's opinion.
- **Before / after:** while a draft is shown, **Show before** switches the canvas to your diagram as it was, and back.
- Edit with Claude can now also line shapes up, even out gaps, match sizes and move shapes.

- **Tidy arrow labels** (Arrange menu and the canvas right-click menu): moves the labels of the selected arrows (or all) along and beside their arrows to spots where they don't cover shapes, other labels or other arrows, instead of sitting on top of lines. Route arrows around shapes now does this for the arrows it routes, and Claude can use it when improving the look.

- **Answer Claude's questions:** each question in Claude's review now has an answer box. Your answers are kept with the review (also after closing the app), saved in the review notes, sent with the next review (**Review again with my answers…**) and with **Fix with Claude**, so Claude takes what you meant into account.
- **Move the Review and Edit with Claude panels** by dragging their title bar; they stay where you put them. Double-click the title bar to put a panel back in its usual place and size.

### Changed
- **Fewer crossing arrows:** Route arrows around shapes (and Claude's routing) now picks the sides arrows attach to so they cross each other as little as possible, avoids crossing the arrows it isn't moving, and swaps the order of arrows that share a side when that removes a crossing. Several arrows between the same two shapes run side by side.
- **Straight short arrows:** an arrow between two shapes that face each other across a small gap is routed straight across instead of with a little step.
- The layout score also counts an arrow label lying across another arrow.

- **Clearer Review panel:** Claude's review and the automatic checks are now two titled sections. Claude's review says when it was made and that it doesn't change as you edit, with a **Review again** button. The automatic checks say they are worked out on your computer without AI and update as you edit, with their count (for example "2 notes") beside their title. The footer link to ask Claude for a review only shows when no review of Claude's is open.

### Fixed
- **Edit with Claude** and **Improve the look** could fail at once with "The compiled grammar is too large": the diagram tools are no longer sent in Anthropic's strictly checked form (FlowSketch already checks every change Claude asks for before it touches the draft).

## [0.1.57] - 2026-11-23

### Added
- **Fix several review findings at once:** in Claude's review, tick the findings you want dealt with and press **Fix N with Claude…**: Edit with Claude gets them as one request and works through them together. **Choose all open** ticks every finding not yet fixed.

- **Show last review:** AI ▸ **Review this page** now has **Run review…** and **Show last review**. Claude's last review of each page is kept on this computer, together with which findings are fixed, so you can come back to it later (even after closing the app) and carry on with what's left. The Review panel also offers **Show Claude's last review** when it isn't showing. Closing Claude's review (✕) only hides it.

### Changed
- **Back to the review after fixing:** when you open Edit with Claude from a review, closing it (after Apply, Discard or ✕) brings the Review panel back with Claude's findings, so you can deal with the rest without reviewing again. Findings fixed by an applied draft are marked **Fixed** (struck through); you can also mark one as fixed yourself (✓, for something you fixed another way) or undo the mark. Saved review notes say which findings were fixed.

## [0.1.56] - 2026-11-23

### Added
- **Edit with Claude** (AI menu, and AI on the canvas right-click menu): say what to change ("add a token cache between the API and the identity provider and renumber the steps") and Claude works through it step by step on a **draft**. The panel lists each step as it happens, the cost so far, Claude's summary and the changes; the canvas shows the draft with additions outlined in green, changes in amber and removed items in red. **Apply** puts it all in as one step (one Undo takes it back), **Send** asks for more changes to the same draft, **Discard** drops it. While a draft is shown you can pan and zoom but not edit, so nothing gets mixed up. Choose Medium or High effort, and whether Claude may look at pictures of the draft to check its work. **Stop** halts it at any time.
- **Cost control for Edit with Claude:** every run has a **step limit** (5, 12 or 25; 12 by default) and a **spending limit** ($0.25, $0.50, $1, $2 or none; $0.50 by default), remembered for next time. Before you press Run, the panel shows an **estimated cost** (typical, and the most it could cost within your limits); while it runs, it shows the step and the spend so far against the limit. The run stops before the next step would go over either limit, keeping the draft so far. Claude knows its step budget and is told when two steps are left, so it wraps up rather than being cut off. At the end it reports its **confidence** (high, medium or low) and anything left to check, next to **automatic checks** that list any new problems the draft introduced.
- **Fix with Claude…** on each of Claude's review findings opens Edit with Claude with that finding as the request.

### Changed
- **New AI menu:** everything that uses Claude is now in one place, the **AI** menu: Describe a diagram, Review this page, Edit with Claude, Quick change (the former Change this page) and Forget saved API key. The canvas right-click menu has the same items under **AI**, instead of four separate entries. They are no longer in the Insert menu.
- **Resizable panels:** the Review panel and the Edit with Claude panel can be made wider or taller by dragging their bottom-right corner, and keep that size next time. Double-click a panel's title bar for its usual size. Long text in them (such as an error message) now always wraps instead of running off the side.

### Fixed
- Menus showed two highlighted rows while you moved the mouse: the first row stayed highlighted along with the one under the pointer. Now only the row under the pointer (or the one chosen with the arrow keys) is highlighted, in the menu bar and the right-click menu; an item whose submenu is open stays marked.
- **Edit with Claude** and **Fix with Claude** failed straight away with an "Invalid schema" error from Anthropic: some of the step descriptions sent to Claude (for example where to place a new shape) were written in a form the API doesn't accept. Fixed, with a check that keeps every AI tool description in the accepted form. API errors now read as a plain sentence instead of raw JSON.
- **Edit with Claude** then failed with "Too many strict tools (22)": Anthropic accepts at most 20 strictly checked tools per request. Tools that take no input are now sent without strict checking (it adds nothing for them), so a request uses 15. A check now keeps every AI request within all of Anthropic's limits for these tools.

## [0.1.55] - 2026-11-23

### Added
- **Review with Claude (AI)** (Insert menu, canvas right-click menu, or the Review panel): Claude checks the page against a short **brief** you write (what it shows, the system or domain, the audience, assumptions, what to check) and its knowledge of the subject. It looks for wrong or outdated facts, missing steps or parts, wrong order or direction, naming and inconsistencies. The findings appear in the Review panel with severity, explanation and a suggested change; click one to select its items. Choose Medium or High effort, include a picture of the page and hover notes, and optionally let Claude **search the web** for current facts (with sources listed). The panel shows an estimate of what the review cost. The brief is saved with the diagram as you type, and the dialog remembers your choices; **Clear form** empties it. **What will be sent** shows exactly what goes to Anthropic. **Save review notes** (the download button on Claude's review) saves the review as a Markdown file you choose: verdict, summary, brief, findings with the items they concern, questions and sources.

## [0.1.54] - 2026-11-22

### Added
- **Review panel** (View ▸ Review diagram, or right-click the canvas): lists likely mistakes on the page and keeps the list up to date as you edit: arrows with a loose end or cutting through shapes, shapes on top of each other, duplicate or missing step numbers, a play order that doesn't follow the numbers, arrows without a step number, shapes without a label or not connected to anything, and empty containers. Click an issue to select its items and bring them into view; some have a one-click fix (**Move apart** for overlapping shapes, **Renumber steps**, **Play in label order**, **Route around shapes**, **Delete it**); hide the ones you don't care about. It works offline and uses no AI.

## [0.1.53] - 2026-11-22

### Added
- **Step numbers close up too:** delete arrow 3 (with Delete, Cut or the eraser) or remove the number from its label, and 4 becomes the new 3, 5 the new 4, and so on; the play order follows. Changing "3" to "5" now moves that step like an item in a numbered list. If another arrow still has the number (3a after deleting 3b), nothing moves. Undo puts everything back; Edit ▸ Preferences ▸ **Keep arrow step numbers in sequence** turns it off.
- **New arrows play last:** while arrows play in order, a newly drawn (or pasted, or duplicated) arrow plays after the last step until you give it a step number; a label without a clear number keeps it there, and removing an arrow's number moves it to the end. Arrows that aren't in the order now play at the end instead of standing still.

### Fixed
- A new arrow could join the play order on its own, in the middle of it (it took the place of an arrow whose style had been saved as the arrow tool's default, copied with Paste style, or duplicated). Styles and copies no longer carry a place in the play order, and Paste style keeps each arrow's own place.
- An arrow in the play order whose animation is turned off is now skipped: the steps around it play on without a pause where it was.

## [0.1.52] - 2026-11-22

### Added
- **Step numbers renumber themselves:** change an arrow label from "7b" to "8" and the arrows already numbered 8, 9… become 9, 10…, like a numbered list (dotted sub-steps such as 8a.1 move with their step). A letter ("8a") still joins step 8 instead. One Undo puts them back. Turn it off in Edit ▸ Preferences.
- **The play order follows the labels:** when a page's play order came from its step numbers, editing a label (or Find and replace) works the order out again, so the animation stays in step with the numbers. This includes a newly drawn arrow: label it "6c" and it plays with 6a and 6b; label it "3" and it becomes step 3, with the old 3 onwards moving up.
- **Renumber step labels** (Animation menu, and **Renumber labels** on the Set play order bar): rewrites the numbers at the start of arrow labels to match the play order — 1, 2, 3…, with 4a, 4b for arrows playing together — closing gaps. Reorder by clicking in Set play order, then renumber.
- **Play in label order on every page** (Animation menu): works out the play order from the labels on all pages at once.

## [0.1.51] - 2026-11-22

### Added
- **Diagram themes:** one click gives the whole diagram a coordinated look — Whiteboard, Pastel, Blueprint, Dark or Mono. Pick one in the Inspector's **Theme** section (nothing selected) or View ▸ Diagram theme. It recolours the background, grid, shapes, text, arrows, containers and arrow highlights on every page, keeps shapes that had different fills different, and new shapes and arrows follow it. Locked items and pictures are left alone. Undo goes back.
- **Shape motion** in one control: **Still**, **Calm**, **Natural** or **Lively**, in the Inspector (nothing selected), sets how strongly and how fast every shape moves.
- **Round-trip pause for all arrows:** in the Inspector's **Arrow highlight (all arrows)** section and the Animation settings, how long two-way highlights wait at the far end before coming back.

### Changed
- The grid is drawn in a light colour on dark canvas backgrounds, so it stays visible.
- **Glow** on arrow highlights is now a clearly visible soft halo (it was so faint it hardly showed), and Glow, Opacity and Length have tooltips.

## [0.1.50] - 2026-11-20

### Added
- **Glow and opacity for all arrows:** the Inspector's **Arrow highlight (all arrows)** section (nothing selected) now also has **Opacity** and **Glow**, to make every arrow's highlight subtler or bolder at once.
- **Playing in order** section in the Inspector (nothing selected), for arrows that play one step at a time:
  - **Pause between steps** (0–5 s, was always 0.35 s), so viewers have time to read each caption; the loop length follows.
  - **Caption size** (Small, Medium, Large) and **Caption at** (Bottom or Top), for step captions in the live view, GIF and video exports and the HTML player.
  - The **Step captions**, **Highlight each step** and **Camera follows steps** switches, all in one place (they are still in the Animation menu too).

### Fixed
- In the live view, step captions are centred in the visible part of the canvas and kept clear of the toolbar and Inspector.

## [0.1.49] - 2026-11-20

### Added
- **Arrow highlight settings for all arrows at once:** with nothing selected, the Inspector has a new **Arrow highlight (all arrows)** section (also in Animation ▸ All animation settings). **Thickness**, **Highlight colour**, **Return colour**, **Segments** and **Highlight length** change every arrow on every page in one go, replacing any arrow's own value for that setting, and new arrows follow them too. Locked arrows are left alone. You can still fine-tune one arrow afterwards.
- **Highlight thickness:** how much thicker the moving highlight is than the arrow's line, for all arrows or for one arrow in its Inspector. It used to be fixed.
- **Arrow speed** in the same section speeds up or slows down every arrow, now including arrows that play one step at a time (the loop length adjusts to match).

## [0.1.48] - 2026-11-20

### Fixed
- **Security updates:** a damaged or deliberately malformed ZIP file could freeze the app while importing icons (fixed in the fflate library, now at 0.8.3). The test tools' web library (undici) is also updated; it isn't part of the app.

## [0.1.47] - 2026-11-20

### Added
- **File ▸ Close:** closes the diagram and leaves a blank one. If it has changes not saved to a file, it asks first: **Save** (closes once saved; if you cancel the Save dialog it stays open), **Don't save**, or **Cancel**.
- **Change this page (AI):** Insert ▸ **Change this page (AI)…** (also on the right-click menu) edits the diagram that's already there. Say what should change, for example "add a cache between the API and the database and colour the databases green". Claude suggests the edits, listed in plain words. Untick any you don't want, then **Apply**: one step, undone with one ⌘Z, and what changed is selected. It can add, connect, remove, rename, reshape and recolour shapes, change arrows (style, heads, direction) and group shapes into containers. Everything else stays where it is. Like Describe a diagram, it's opt-in and uses your own Anthropic API key. Pressing **Suggest changes** sends this page's text, shapes, colours, positions and arrows along with your request.

### Changed
- **The API key is kept more safely in the desktop app:** with **Remember**, it now goes in the **macOS Keychain** (encrypted, tied to your Mac login) instead of the app's storage. A key remembered before is moved into the Keychain the first time you open an AI dialog.
- **The desktop app's window has a content security policy:** it may only load its own files and connect to itself and the Anthropic API.
- **In the browser, a remembered API key is now encrypted:** tick **Remember in this browser**, choose a passphrase, and only the encrypted key is stored. Next time, unlock it with the passphrase once per tab. A key remembered before without encryption is removed from storage the first time you open an AI dialog (it stays for that tab).
- **The web app's built version has the same content security policy** as the desktop app.

## [0.1.46] - 2026-11-16

### Changed
- **New diagrams start with still shapes.** Arrows still animate. Pick a shape animation (Inspector, or Animation ▸ All animation settings) to bring shapes to life. Existing diagrams and the sample templates keep their motion.
- **Moving or resizing a shape keeps where its arrows are attached.** Routed arrows find a fresh way round from the same points, instead of jumping to other sides.
- **Elbow arrows run straight into their arrowheads.** Every elbow arrow now leaves and enters a shape with a straight stretch (longer where there is an arrowhead) before turning, so corners no longer sit right at a head. Corner rounding never eats into that stretch.
- **Routed arrows keep off container borders,** where a line along a dashed border was hard to see.
- **Several arrows into one shape spread out:** when arrows meet the same side of a shape, each gets its own point along that side (the ¼, ½, ¾ snap points for up to three), in the order they come from. Their routes are then laid out so they don't run on top of each other.
- **Arrow Segments now works in play order too:** an arrow that plays as a step (numbered labels, sequence diagrams, Play in order) sends a train of highlights, one after another, during its step. Its step lasts until the last one arrives. Before, Segments was ignored there.
- **Segments stay separate on short arrows:** with several segments looping, each highlight is kept short enough to leave a gap to the next. Before, long highlights on a short arrow merged into what looked like a single bar.
- For an arrow in a play order, the Inspector now says that Speed and Delay don't apply in a step.

## [0.1.45] - 2026-11-16

### Added
- **Select similar:** right-click an item (or use Edit ▸ Select similar) to select everything on the page like it. **Same kind** picks every shape of that kind (all rectangles, all diamonds), all arrows, or all plain lines. Or match by **Same kind and look**, **Same fill colour**, **Same line colour** or **Same animation**. Then change the colour, arrowheads, animation or any other property in the Inspector once, and every selected item changes together. With several items selected, items like any of them are added. Locked items are left out. The Inspector shows what is selected, for example "6 × Rectangle".

## [0.1.44] - 2026-11-15

### Added
- **Describe a diagram (AI):** Insert ▸ **Describe a diagram (AI)…** (also in the right-click menu). Describe what you want in your own words, and Claude drafts it as a diagram. You can read or edit the draft, ask for changes ("add a cache between the API and the database"), and insert it, laid out and animated like any diagram from text. Numbered steps in the description play in order. It is opt-in and needs internet and your own Anthropic API key (usage is billed to your Anthropic account). Only what you type in the dialog is sent, and only when you press **Draw it** or **Change draft**. The key stays in this window unless you tick **Remember on this computer**, and **Forget key** removes it. You can choose Opus (best), Sonnet or Haiku (faster, cheaper). The dialog keeps your last session on this computer: when you open it again, the prompts you used and the Mermaid that was drawn (with your edits) are still there. The prompt stays in the box after drawing, so you can tweak it and press **Draw again**, or **Edit** an earlier prompt from the list.

## [0.1.43] - 2026-11-15

### Added
- **UML, ER and BPMN shapes:** the **Shape library** (press **S**, or Insert ▸ Shape library…) now has sections for **UML** (class, actor, package, component, note), **entity-relationship** (entity), and **BPMN** (start, intermediate and end events, exclusive and parallel gateways, data object), next to the basic shapes. Event, gateway, actor and data-object names sit underneath the symbol.
- **Class and entity boxes with compartments:** a UML class starts as *name / attributes / operations*, an ER entity as *name / columns*. Separate the sections with a line of just `--`: the name is bold and centred, the rest left-aligned under divider lines, and the box grows to fit. Starting to type on a selected class or entity replaces just its name.
- **Crow's-foot arrowheads** for ER relationships: one, one and only one, zero or one, many, one or many, zero or many (in the Inspector's arrowhead lists).
- **Network icons** in the Shape library: server, database, router, firewall, load balancer, cloud, internet, network, Wi-Fi, API, desktop, laptop, phone, printer and users.

### Changed
- Files now use format version 16 (for the new shapes and arrowheads). Older files open as before, but files saved with this version need this version of FlowSketch or later.

## [0.1.42] - 2026-11-15

### Added
- **Open draw.io and Excalidraw files:** **File ▸ Open** (or dropping a file on the window) now also reads **draw.io / diagrams.net** files (`.drawio`, including compressed ones and several pages) and **Excalidraw** files (`.excalidraw`), and turns them into a FlowSketch diagram you can animate. Shapes, text, colours, dashed lines, arrows (with their waypoints, arrowheads and labels), groups, containers (draw.io swimlanes, Excalidraw frames), pen strokes and embedded pictures come over; Excalidraw drawings keep their hand-drawn look. The original file is never changed: Save asks where to keep the FlowSketch copy. Anything that can't be brought over is mentioned in the message after opening.
- **Export to Mermaid:** **Export ▸ Mermaid flowchart (.mmd)** saves the current page as Mermaid text (and **Export ▸ Copy as Mermaid** copies it), with shapes, labels, dashed, thick and two-way arrows, and containers as subgraphs, laid out across or down the way most of your arrows point. Positions, colours and animation aren't part of Mermaid, so they're left out.

## [0.1.41] - 2026-11-15

### Added
- **Equal-spacing guides:** while you drag a shape, it snaps to spots where its gaps to its neighbours are equal, either halfway between the shapes on either side or repeating a gap that's already there in the same row or column, and pink measurements show the equal gaps and their size. They work alongside the alignment guides (the nearer snap wins) and are switched with them in **View ▸ Alignment guides**.
- **Same size as a neighbour:** while you draw a shape, or resize one by a side or corner, a width or height that comes within a few pixels of a nearby shape's snaps to exactly that size (as in PowerPoint and Visio), and pink size marks on both shapes show which one it matched. Keep dragging to go past it. Hold Shift (square shapes, or keeping proportions) to draw without it. Also switched with **View ▸ Alignment guides**.

## [0.1.40] - 2026-11-14

### Added
- **Find and replace:** **Edit ▸ Find…** (⌘F) opens a find bar that searches the text of shapes, text boxes, arrow labels, container titles, icon labels and hover notes, on every page or just this one, with an optional **Aa** (match case). It shows how many matches there are; Enter (or ⌘G) goes to the next one, ⇧Enter (⇧⌘G) to the previous one, switching page when needed, selecting it and bringing it into view, and every match on the page is outlined. **Edit ▸ Find and replace…** (⌥⌘F) adds a replace row: **Replace** changes the current match and moves on, **Replace all** changes them all (each is one undo step; locked items are left alone). Esc closes the bar.

## [0.1.39] - 2026-11-14

### Added
- **Line jumps:** where two arrows cross, the one on top hops over the other with a small arc (up, or to the left on an upright line), as in Visio and draw.io, so crossings are easy to read. Crossings close together share one wider hop, and there are no hops right next to an arrowhead or on sequence-diagram lifelines. The hops follow moving shapes and appear in every export and the HTML player. On for new diagrams; turn them on or off with **View ▸ Line jumps**, the canvas right-click menu, or the Inspector's Background section. Diagrams made before this version keep their look until you turn them on.

### Changed
- Files now use format version 15 (the line-jumps switch is saved with the diagram). Older files open as before, but files saved with this version need this version of FlowSketch or later.

## [0.1.38] - 2026-11-14

### Fixed
- **Renaming a diagram and saving:** after you change the name in the header, the next **Save** asks where to save and suggests a file with the new name (instead of quietly writing to the file with the old name); after that, Save writes back to the new file. The name now takes effect as you type, and ⌘S now works while you're still typing in the name field (or any other field).

## [0.1.37] - 2026-11-14

### Added
- **Interactive HTML player:** the exported HTML file now has controls at the top: play/pause, start again, and, when arrows play in order, **Previous** / **Next** to go through the flow one step at a time (also the ← → keys; Space plays and pauses), with a step counter. Each Next plays one step and pauses.
- **Links between pages:** in the Inspector's new **Interactive player** section, **Link to page** makes an item clickable in the HTML player: clicking it opens that page (for example from an overview to a detail page), and **Back** (or Backspace) returns. Linked items show a small blue badge. Files with several pages also get a page menu in the player.
- **Notes on hover:** **Note on hover** (same section) is shown as a tooltip when someone points at the item in the HTML player.

### Changed
- Files now use format version 14 (links and notes are saved with the diagram). Older files open as before, but files saved with this version need this version of FlowSketch or later.

## [0.1.36] - 2026-11-14

### Added
- **Camera moves:** when arrows play in order, the view can zoom in on each step (the arrows and the shapes at their ends) and pull back to the whole picture at the end, like a presentation. Steps close together share one shot, so the camera doesn't jump back and forth. It shows while playing, in Present mode, in GIF, video and PNG exports, and in the HTML player. Turn it on with **Animation ▸ Camera follows steps**, or the **Camera** button on the Set play order bar; the loop gets a little longer to make room for the moves. While the camera is playing in the editor, clicking the canvas pauses and returns to your own view.

### Changed
- Files now use format version 13 (the camera switch is saved with the diagram). Older files open as before, but files saved with this version need this version of FlowSketch or later.

## [0.1.35] - 2026-11-14

### Changed
- **Highlight each step** is now easy to see: the shapes in the playing step get a solid outline and glow in the arrow's highlight colour, and everything else fades back further. It was too faint to notice before, especially zoomed out.
- **Dotted sub-steps in label order:** arrows numbered like "8a.1", "8a.2", "8a.3" now play together right *after* step 8 (8a, 8b, 8c) and before 9, instead of at the same time as 8a. Each extra level (8a.1.1…) plays after the one above it.

## [0.1.34] - 2026-11-14

### Added
- **Step captions:** when arrows play in order, the playing step's arrow labels can show as a subtitle at the bottom ("2. Ask the agent"; arrows in the same step are joined with " · "). They appear in playback and in GIF, video, PNG and HTML player exports. Turn them on with **Animation ▸ Step captions**, or the **Captions** button on the Set play order bar.
- **Highlight each step:** the shapes at both ends of the playing step's arrows glow in the arrow's highlight colour while everything else dims a little, so the flow is easy to follow in a big diagram. Containers stay as they are. Turn it on with **Animation ▸ Highlight each step**, or the **Highlight** button on the Set play order bar.

### Changed
- **Arrows without a step number** no longer loop non-stop while the rest of the diagram plays in order. With **Play in label order** (and Mermaid imports with numbered labels), an unnumbered arrow plays right after the numbered arrow that leads into the shape it starts from — for example, arrows fanning out from a shape play together straight after the step that reached it. Arrows outside the play order otherwise stay still.
- Files now use format version 12 (both switches are saved with the diagram). Older files open as before, but files saved with this version need this version of FlowSketch or later.

## [0.1.33] - 2026-11-13

### Changed
- The README now has a **roadmap** of features planned for the future: step captions and camera moves for animated walkthroughs, line jumps, swimlanes, Find, layers, a command palette, draw.io/Excalidraw import and more.

## [0.1.32] - 2026-11-13

### Changed
- **New arrows are elbow arrows by default.** The arrow tool now starts out drawing right-angled arrows (as in Visio and draw.io), and **Reset default style** goes back to elbow. If you've already chosen a routing for the arrow tool, it's kept. The line tool still draws straight lines, and sequence-diagram messages stay straight across.

## [0.1.31] - 2026-11-13

### Added
- **Arrowhead size:** arrows with a head now have an **Arrowhead size** setting in the Inspector (50%–300%; 100% is the usual size for the line width). Set it with the arrow tool active and every new arrow gets it; set it on selected arrows to change just those. **Set as default style** and Copy/Paste style carry it too.

### Changed
- Files now use format version 11. Older files open as before, but files saved with this version need FlowSketch 0.1.31 or later.

## [0.1.30] - 2026-11-13

### Fixed
- **Moving a shape re-routes its arrows.** Elbow arrows with a set route (from Route arrows around shapes, a Mermaid import or dragging their segments) no longer cling to their old waypoints when you move or resize a shape they're attached to, which gave kinks and arrows running along a shape's side. While you drag they follow the shape directly, and when you let go they find a fresh way round the shapes and meet each shape straight on. Arrows that move along with the shapes keep their route.

## [0.1.29] - 2026-11-13

### Fixed
- **Rounded elbow arrows no longer get a sharp corner next to a shape.** On an arrow with a set route (from Route arrows around shapes, a Mermaid import or dragging its segments), the corner closest to each end could turn sharp while the shapes floated, because the arrow's end moved a few pixels but its route didn't. The route now stays lined up with its ends, so every corner keeps its radius.

## [0.1.28] - 2026-11-13

### Fixed
- **Save writes back to your file again after reopening.** FlowSketch now remembers which file each diagram came from, so File ▸ Save keeps saving to that file after the app (or the browser tab) is closed and reopened, or when you reopen the diagram from Recents, instead of asking where to save as if it were Save as. In the desktop app the permission to write files you chose is now kept between launches. In Chrome and Edge, the first Save after reopening may ask once whether FlowSketch may edit the file. (Safari can't write back to files at all, so there Save always downloads a copy — use the desktop app or Chrome to save in place.)
- **Shift-drag keeps a move straight.** Holding Shift while dragging a selected shape (or selection) now moves it only horizontally or vertically, as in Visio and PowerPoint, instead of deselecting it. Shift-click still adds a shape to the selection, or takes it out.

## [0.1.27] - 2026-11-13

### Added
- **Play in label order:** Animation ▸ **Play in label order** (also **From labels** on the Set play order bar) reads the step numbers at the start of your arrow labels — "1.", "2.", "4a.", "4b." — and plays the arrows in that order. Arrows with the same number and different letters (4a, 4b) play together; arrows without a number keep animating all the time. Flowcharts you import from Mermaid with numbered labels play in that order straight away.
- **Sub-step badges:** in Set play order, arrows that play together are shown as 4a, 4b, 4c… instead of all showing 4, and the Inspector says "Plays as step 4b of 7".

## [0.1.26] - 2026-11-13

### Added
- **Diagram from text remembers your last script:** the box opens with the last Mermaid text you inserted (or pasted onto the canvas), so you can tweak it and insert again. It's kept in this browser (and separately in the desktop app).
- **Arrange ▸ Route arrows around shapes** (also on the right-click menus): the selected arrows, or all arrows on the page, become elbow arrows that go round shapes instead of through them, and arrows meeting the same side of a shape spread out along it. The routes are saved as ordinary waypoints, so you can still drag the segment bars, and **Reset route** on an arrow goes back to the automatic route. One undo step.

### Changed
- **Moving an arrow's end gives it a fresh route.** Dragging the start or end of an arrow drops its old waypoints, so it no longer twists back through them. When you let go, an elbow arrow between two shapes finds its way round the shapes again, starting from the snap point you dropped it on.
- **Flowcharts from Mermaid are laid out more like Mermaid does:** a subgraph's `direction` is only used when none of its shapes link outside it (Mermaid's own rule), so a group of targets fed from one side stacks up and down instead of lining up behind each other; shapes are placed in the order they appear in the text (so the first one, like an End User, comes first); and the gaps between shapes grow to fit the arrows' labels. If your arrows are elbow arrows, they're also routed around shapes straight away.

## [0.1.25] - 2026-11-13

### Changed
- **Arrows that play one after another now all move at the same speed.** Before, every arrow got the same amount of time, so long arrows rushed and short ones crawled. Each step now lasts as long as its arrow needs, with the same short pause between steps, and the loop length is set from that whenever you change the order: more (or longer) arrows mean a longer loop. Moving shapes afterwards keeps the speeds even.
- **Arrows with heads at both ends play out and back.** Imported two-headed arrows (`<-->` in flowcharts, `<<->>` in sequence diagrams) get the round-trip highlight, and so does any two-headed arrow you put in a play order.

## [0.1.24] - 2026-11-12

### Added
- **Choose the order arrows play in:** Animation ▸ **Set play order…** (also on the right-click menu for arrows) puts a numbered badge on every arrow. Click arrows in the order they should play: 1, 2, 3… Shift-click an arrow to have it play at the same time as the previous one, and click a numbered arrow again to take it out (the numbers after it close up). **Clear** starts again; **Done** or Esc finishes. The arrows then play one step after another and the loop repeats; arrows left out keep animating all the time. Each click is one undo step, and the loop gets longer if it's too short for the number of steps.

## [0.1.23] - 2026-11-12

### Added
- **Three snap points on each side:** when you draw or drag an arrow onto a shape there are now three points to attach to on every side (in the middle, and halfway between the middle and each corner) instead of one, so several arrows can meet a side without piling up. On rounded shapes such as ellipses and diamonds the points sit on the outline. The nearest point always wins.

## [0.1.22] - 2026-11-12

### Added
- **Steer elbow arrows with waypoints:** a selected elbow arrow shows a small bar in the middle of each segment. Drag a bar to slide that segment sideways; the arrow keeps its right angles and stays attached. Dragging the first or last segment adds a short jog next to the shape, so even a simple L-shaped arrow can be routed round things. **Reset route** in the Inspector goes back to the automatic route.
- Double-click a waypoint on a straight or curved arrow to remove it.

### Changed
- Elbow arrows no longer show the faint mid-dots and loose bend points, which pulled their right angles out of shape; the segment bars replace them.

## [0.1.21] - 2026-11-12

### Added
- **⌘-drag to duplicate** (Ctrl-drag on Windows), as in Visio: hold ⌘ and drag a shape, arrow or selection to pull away a copy, leaving the original where it was. Alt/Option-drag still works too. One drag is one undo step.

### Fixed
- **Set as default style** on an arrow now also saves its corner radius and curve, so new arrows get them too. Copy style / Paste style carry them as well.

## [0.1.20] - 2026-11-12

### Added
- **Move arrow labels by dragging them:** press on an arrow's label and drag it out of the way; the arrow itself stays put. The label keeps its place relative to the arrow when you move the connected shapes. Drag it back close to the line and it snaps onto the line again. One drag is one undo step. The Label offset slider in the Inspector now reaches further (±200 px).
- **Set an arrow label's width:** a selected arrow's label shows a dashed box with a handle on each side. Drag a handle to make the label narrower or wider; the text wraps onto more lines and the box grows downwards to fit. The Inspector has a Label width slider and **Fit label to its text** to go back to a single line.

### Changed
- Files now use format version 10. Older files open as before, but files saved with this version need FlowSketch 0.1.20 or later.

## [0.1.19] - 2026-11-11

### Added
- **Messages play one after another:** in a sequence diagram the messages can now light up in order (message 1, then 2, then 3…) instead of all at once, so playback and exported GIFs and videos tell the story step by step. Imported sequence diagrams do this automatically. For any arrows, choose Animation ▸ Play messages in order (with arrows selected, or for every sequence-diagram message on the page) or right-click ▸ Play in order; Play arrows together switches back. The loop is lengthened if it's too short (about 1.2 seconds per message), and the Inspector shows which step an arrow is.

### Changed
- Files now use format version 9. Older files open as before, but files saved with this version need FlowSketch 0.1.19 or later.

### Fixed
- Sequence-diagram messages always flow the way their arrow points. Before, if the arrow tool was set to the round-trip highlight, messages lit up out and back again. Messages already in a diagram become one-way when you choose Animation ▸ Play messages in order.
- Mermaid labels keep text in angle brackets, such as `Bearer <Entra_Token>`; before, it was removed as if it were an HTML tag. Real formatting tags such as `<b>` are still removed.
- A Mermaid `rect rgb(…)` block in a sequence diagram is now a tinted background band in that colour, as in Mermaid, instead of a frame titled "rect · rgb(…)".

## [0.1.18] - 2026-11-11

### Added
- **Activation bars in sequence diagrams:** the narrow boxes on a lifeline that show when a participant is busy. Mermaid's `activate` / `deactivate` and the `A->>+B` / `B-->>-A` shorthands create them when you import, and the new **Activation** tool in the Sequence palette draws one: drag down a lifeline, or click for a short one. Overlapping bars stack slightly to the right, bars move with their participant, and dragging a bar's end makes it longer or shorter. Messages start and end at the edge of an active bar instead of the middle of the lifeline.

### Changed
- Files now use format version 8. Older files open as before, but files saved with this version need FlowSketch 0.1.18 or later.

## [0.1.17] - 2026-11-11

### Added
- **Draw sequence diagrams by hand:** the new Sequence button on the toolbar opens a palette of sequence tools. **Participant** and **Actor** add a box (or pill) with a dashed lifeline, lined up with the others at the same height. **Message** and **Reply** (dashed) are dragged from one lifeline to another and stay level; clicking a lifeline with Message, or using **Message to itself**, adds a loop back. **Note** adds a sticky note, and **Frame** drags out a see-through loop / alt / opt frame and lets you type its title. Lifelines grow when you add messages below them, and each new item is selected so you can type its text straight away. Each tool remembers its own style.

### Changed
- Messages and replies in sequence diagrams imported from Mermaid now have open arrowheads, the same as messages drawn with the sequence tools and the arrow tool. The Reply tool uses an open arrowhead too.

## [0.1.16] - 2026-11-11

### Added
- **Pages:** one file can now hold several diagrams, as tabs along the bottom. Click + (or Insert ▸ New page) to add a page, click a tab to switch, double-click to rename, and right-click a tab to duplicate, move or delete it. Each page keeps its own shapes and remembers where you were looking; icons, pictures and animation settings are shared. Exports (GIF, video, PNG, SVG, HTML player) export the current page.
- **Sequence diagrams:** paste or type a Mermaid `sequenceDiagram` (Insert ▸ Diagram from text, or straight onto the canvas). Participants and actors become boxes with dashed lifelines, messages become animated arrows (solid, dashed replies, async and "lost" messages, messages to itself), with `autonumber` numbering, notes as sticky notes, and loop / alt / else / opt / par / critical / break blocks as titled frames. Moving a participant moves its lifeline and messages with it, an arrow dropped on a lifeline attaches there at that height, and dragging the bottom of a lifeline makes it longer or shorter.

### Changed
- Files now use format version 7. Older files open as before (as a single page), but files saved with this version need FlowSketch 0.1.16 or later.

## [0.1.15] - 2026-11-11

### Added
- **Rounded elbows:** arrows and lines with Elbow routing have a Corner radius in the Inspector. 0 keeps sharp right-angle corners; larger values round each bend. The arrow tool remembers it for new arrows.

### Fixed
- **Curved arrows now curve.** Choosing Curved used to look the same as Straight until you moved the Curvature slider; now it gives a gentle curve straight away, and Curvature (also when setting the tool's default) adjusts it. Existing arrows that were "curved" but drawn straight are now shown as Straight, so they look exactly as before. New arrows are straight by default.

### Changed
- Files now use format version 6. Older files open as before, but files saved with this version need FlowSketch 0.1.15 or later.
- **A new shape or arrow is selected as soon as you draw it,** while the drawing tool stays active for the next one. The Inspector shows its properties straight away, and you can just start typing to label it.
- **Type to label:** with one shape, arrow, text, container or icon selected, typing starts its label (like pressing Enter and typing). One-letter tool shortcuts (R, A, T, …) work when nothing is selected: press Esc first. Esc from a drawing tool now also clears the selection, so one Esc is enough.

## [0.1.14] - 2026-11-11

### Changed
- **Safer input handling:** pasted or typed flowchart text is limited in size (500 shapes, 2,000 arrows, 20 levels of subgraphs, lines up to 2,000 characters), and hidden or direction-changing characters that can disguise text are removed from labels. Icon ZIPs that would unpack to more than 400 MB or 20,000 files are refused (protects against "zip bombs"). Saved preferences are checked when FlowSketch starts, so damaged settings fall back to defaults instead of causing problems.

### Added
- **Diagram from text:** Insert ▸ Diagram from text (Mermaid) turns a Mermaid flowchart into a laid-out, animated diagram: names become shapes (boxes, rounded boxes, pills, diamonds, circles, databases, hexagons, parallelograms), arrows become animated arrows with their labels, and subgraphs become containers. You can also paste flowchart text, even just `User --> GE --> MCP Server`, straight onto the canvas. Shapes and arrows use your default styles. Styling and click actions in the text are ignored.
- **Auto-layout:** Arrange ▸ Auto-layout (also in the right-click menus) arranges the selected shapes, or the whole diagram, left to right, top to bottom, right to left or bottom to top along their arrows. Each container's contents are arranged inside it and the container moves as one block. One undo puts everything back.

## [0.1.13] - 2026-11-03

### Changed
- The README's Mac app section now covers a first install from scratch, updating to a new version, and fixes for common problems (a refused `git pull`, `cargo` not found, an old version in About, the macOS first-launch warning, a failing build).

## [0.1.12] - 2026-11-03

### Added
- **Match size:** select the shape to copy the size from first, Shift-click the others, then choose Match size (right-click or Arrange) ▸ Width, Height or Both. Width and Height change only that side (turn on "keeps each shape's proportions" in Edit ▸ Preferences to scale the other side too); Both makes them exactly the same size. Shapes keep their centre; text, arrows, containers and locked items are left alone.

## [0.1.11] - 2026-11-03

### Added
- **FlowSketch as a Mac app:** FlowSketch can be built as `FlowSketch.app` that runs in its own window from Applications or the Dock, without a browser or Terminal. Save, Open and exports use the normal macOS dialogs, and Save writes back to the file you opened. See "Desktop app" in the README for the one-time setup.

## [0.1.10] - 2026-11-02

### Added
- **Next fill colour while drawing:** hold ⌘ (Ctrl on Windows) while drawing a shape and it gets the next colour along the palette row (Pale yellow → Pale green → Pale teal …, wrapping round). The shape tool remembers it, so the next shape of that kind starts from there. Shapes with white, grey, custom or no fill start at Pale red. Hold ⌘ while choosing Add container to do the same for containers.

## [0.1.9] - 2026-11-02

### Changed
- **Containers look simpler:** one outline with the title inside at the top-left, without the line under the title. New containers are square-cornered with a dashed border. Existing containers keep their colours and corners; change the corners with Corner radius in the Inspector.

## [0.1.8] - 2026-11-01

### Added
- **Quick-connect:** hover a shape and small arrows appear around it. Click one to add a copy of the shape on that side, already connected by an arrow, then press Enter to type its label. Rest the pointer on an arrow for a moment to pick a different shape instead (your recent picks come first). Drag one onto another shape to connect the two, or onto empty canvas to drop a connected copy there. With a shape selected, ⌘/Ctrl + arrow keys do the same. Works for shapes, icons and pictures; a copy of a shape in a container joins that container.

## [0.1.7] - 2026-11-01

### Added
- **Round-trip arrows:** with the travelling highlight, set Direction to ⇄ Round trip and the highlight travels to the end of the arrow and back again, in a different colour on the way back (blue out, pink back by default). It shows a request and its response on one arrow. Choose the return colour and how long it waits at the far end in the Inspector.

### Changed
- Files now use format version 5. Older files open as before, but files saved with this version need FlowSketch 0.1.7 or later.

## [0.1.6] - 2026-10-31

### Added
- **Right-click menu:** right-click an object for cut, copy, paste, duplicate, delete, styles, containers, grouping, order, alignment, swap direction and lock; right-click empty canvas for paste, select all, the grid (dots, lines or plain), snapping, zoom, icons and default styles. Shift+F10 opens it from the keyboard.
- **Containers:** select shapes and choose Add container (right-click, Arrange or Insert) to put a titled frame around them. Moving the container moves everything inside; shapes moved, drawn or pasted inside join it, and shapes dragged out leave it. It grows to fit, Fit to contents shrinks it back, and Remove container keeps what was inside. Deleting a container deletes its contents too (Undo brings them back). Drag a container by its title bar or border; drag across its empty inside to select shapes in it.
- **Default styles are easier to manage:** Set as default style and Reset default style in the right-click and Edit menus, Reset all default styles in Edit, and a reset button in the Inspector while a drawing tool is active.

### Changed
- Files now use format version 4. Older files open as before, but files saved with this version need FlowSketch 0.1.6 or later.

## [0.1.5] - 2026-10-31

### Added
- **Cloud provider icons:** under Icons ▸ Add icons, a Cloud provider icons section links to the official AWS, Microsoft Azure and Google Cloud icon downloads. Choose the ZIP you downloaded and FlowSketch turns it into a library: one icon each (the largest size, light version), with readable names and grouped by category (Compute, Storage, …). Importing a newer package offers to replace the old library. The icons stay in your browser and follow the terms you accepted when downloading them.
- Any ZIP of SVG icons can be added to a library, and a ZIP dropped on the canvas becomes a library. Large packages show their progress while importing.
- Licensing notes: Help ▸ About and the new THIRD_PARTY_NOTICES.md list the included icon sets and their licences, and explain that logos are trademarks of their owners and that cloud provider icons are not included.

### Fixed
- The Show links in the Icons panel no longer get cut off at the panel's edge.

## [0.1.4] - 2026-10-30

### Added
- **More icon sets:** Devicon (1,079 programming languages and developer tools), SVG Logos (2,043 company and product logos in colour), Simple Icons (3,467 one-colour brand marks) and Kubernetes (38 resource icons), alongside Tabler. Filter by set with the chips at the top of the Icons panel, or search all of them at once. Each set downloads the first time you open or search it.
- **Your own icons:** in the Icons panel, choose Add icons to add SVG, PNG, JPEG, GIF or WebP files, a whole folder, or an Iconify JSON icon set to a library. Libraries are kept in this browser; rename, export (as a .flowsketchlib file to share with your team) or delete them under Manage, and switch built-in sets on or off there.
- Drop an SVG file onto the canvas to use it as an icon, or drop a .flowsketchlib file to add it as a library.

### Changed
- Colour icons keep their gradients, so logos look as their makers designed them.
- Files now use format version 3. Older files open as before, but files saved with this version need FlowSketch 0.1.4 or later.

## [0.1.3] - 2026-10-30

### Added
- **Icons:** an Icons panel on the left (toolbar button, Insert ▸ Icons, or Shift+I) with the 6,257 Tabler Icons. Search by name, then drag an icon onto the canvas or click to add it. Recently used icons are listed first.
- Icons work like shapes: arrows attach to them, they can have a label (below or to the right), and they float and wobble with the animation. In the Inspector you can recolour them, draw them hand-drawn, and give them a circle or square background.
- Icons stay sharp at any zoom and in every export, and are saved inside the .flowsketch file, so diagrams open anywhere.

### Changed
- Files now use format version 2. Older files open as before, but files saved with this version need FlowSketch 0.1.3 or later.

## [0.1.2] - 2026-10-29

### Added
- **What's new:** Help ▸ What's new shows this list of changes in the app.

## [0.1.1] - 2026-10-29

### Added
- **Tooltips:** toolbar tools show their name, shortcut and a one-line how-to. Colour swatches show a colour name with its code, for example "Dark blue · #1864ab".
- **Swap direction** for arrows (Inspector, or Arrange ▸ Swap arrow direction) reverses an arrow without redrawing it. Its curve and label stay where they were.

### Changed
- **Esc always returns to the Select tool in one press**, also while drawing (the shape is cancelled), while typing (the text is kept) and with the More shapes pop-up open.
- The About dialog shows the real version number.

### Fixed
- **Text tool:** clicking on the canvas opens a text box you can type in (it used to disappear straight away). Clicking from one text box to the next works, a new text box is a single undo step, and an empty one you abandon leaves nothing in the undo history.
- Alt-drag copies get their own group instead of joining the original's, and are never locked.
- Animated GIFs play for exactly the loop length (a 2.5 s loop used to play as 2.53 s).
- GIF export shows an error with Retry if the encoder crashes, instead of freezing.
- The GIF export dialog frees the memory used by its result previews.
- Edit ▸ Paste pastes text copied in another app, even after you copied shapes in FlowSketch.
- Locked objects are no longer changed by Paste style, the format painter, Flip or animation presets, and Enter no longer opens their text for editing.

## [0.1.0] - 2026-10-12

First version: a browser editor for hand-drawn flow diagrams that gently animate.

### Added
- 16 hand-drawn shapes, text, freehand pen, highlighter and images, with remembered styles per tool.
- Arrows that stay attached to shapes, with straight, curved and elbow routes and labels.
- Shape motion (float, wobble, boil, sway) and arrow flow (travelling highlight, draw-on, marching dashes, pulse), with seamless loops.
- Export to animated GIF, video, PNG/JPEG, SVG and a standalone HTML player.
- Editable .flowsketch files, autosave in the browser, recent documents and templates.
