---
name: ui
description: Show the person an artifact, a real page in their browser, instead of a long text answer. Use when they ask to see, compare, pick, review, approve or fill in something, such as "show me", "make me an artifact", "let me choose", "make me a form", "give me a dashboard", "an HTML page for this", or when your answer would be a table, a set of options or several questions at once. Also use when they ask to change, filter, deploy or share an artifact you showed.
---

# Show an Artifact

An artifact is a real page you show the person in their browser. You can read back what they do on it, and change it while they watch. You write a short HTML fragment with UI SDK web components and hand it to the `ui` tools. The tools add the document around it, check it, serve it and open the browser.

Never create a folder, a build, a script that writes HTML, or your own CSS framework for this. One fragment is the whole job.

## Steps

1. Call `docs` with no arguments once. It returns how to write a page and a one-line index of the components.
2. Call `docs` again with the components you picked, like `["select", "switch", "tabs"]`, and follow their compositions exactly.
3. Call `show` with an `id`, the fragment as `html`, and `folder` set to the absolute path of the project you are working in. Pass rows as `data` and repeat them with a `data-each` template when there are more than a few.
4. If `show` returns problems, nothing was opened. Fix every line it lists and call `show` again.
5. If the page asks the person something, call `wait` with the same `id`. It returns the button they pressed and every named control's value. Carry on from their answer.

## Write a good page

- Start with one `h1` and one sentence under it. Say what the person is looking at and what you need from them.
- Use a component whenever the person can change something: a switch for on and off, a select or radio group for one of several, checkboxes for many, a slider for a range, tabs or an accordion to keep a long page short, a dialog to confirm something that cannot be undone.
- Use plain elements for the rest: a `table` for rows, `p` and `ul` for text, the layout classes from `docs` for arrangement.
- Give every control a label: wrap it with its text in a `label`, or use its label part, or put it in a `ui-field`.
- One form, one main button. Put `data-variant="solid"` on its native `button`. Button text is Title Case and has no icon.
- Preselect what you would choose, so the person only changes what they disagree with.
- Keep it to what was asked. A page with six controls gets answered. A page with thirty does not.
- For rows the person will filter or search, use the filter attributes `docs` describes. They need no script.
- Never ask for a real password, key or token on a page. What the person submits comes back to you as plain text.

## While the page is open

- `snapshot` reads the page as the person has it now.
- `act` changes it while they watch, for a request like "also select the last two" or "show only the failed ones". Their other choices stay as they were. Use the labels and action names `snapshot` lists.
- `show` with the same `id` replaces the page, for a bigger change.

## Deploy or share

Every artifact is a plain static folder at `<folder>/.ui/<id>/`: an `index.html` and the files it loads, with no build step. When the person asks to deploy an artifact, deploy that folder as a static site with whatever deploy skill or tool is available, from inside that folder, so the project link is stored there and the next deploy updates the same site. A deployed copy has no agent behind it: forms on it do not send anywhere unless you gave the form its own `action` address.
