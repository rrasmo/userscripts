# Userscripts

Miscellaneous browser userscripts. Install with [Tampermonkey](https://www.tampermonkey.net/) (or Violentmonkey / Greasemonkey).

## Requirements

- A userscript manager: [Tampermonkey](https://www.tampermonkey.net/) (Chrome, Firefox, Safari, Edge)

## Installation

1. Install Tampermonkey from your browser’s extension store.
2. Open a `.user.js` file in this repo.
3. Tampermonkey will detect the script and offer to install it. Confirm to add it.

To update: re-open the script file and install again when you pull changes.

## Scripts


| Script                            | Description                                                                                                             | Runs on                                                              |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| **Confluence Sidebar TOC**        | Right sidebar table of contents for Confluence pages. Shows headings, scroll spy, and works on wide and narrow screens. | `https://*.atlassian.net/wiki/`*                                     |
| **Jira Shortcuts**                | **Cmd+Enter** to submit the Create Issue dialog; **Cmd+Opt+O** to open Notifications.                                   | `https://*.atlassian.net/jira/`*, `https://*.atlassian.net/browse/`* |
| **Jira Issue Fields Hover White** | Replaces the default gray hover background on issue field content with white.                                           | `https://*.atlassian.net/jira/`*, `https://*.atlassian.net/browse/`* |
| **Jira Project Favicon**          | Changes the browser favicon to the current Jira project's icon.                                                         | `https://*.atlassian.net/jira/`*, `https://*.atlassian.net/browse/`* |
| **Jira Hide Agents & Apps**       | Hides the Agents and Apps sections on Jira work items.                                                                  | `https://*.atlassian.net/jira/`*, `https://*.atlassian.net/browse/`* |
| **Google Calendar Utils** | Highlights weekends in light gray and today in light blue, across Day/Week/Month/Year/Schedule views; dashed office-hours lines at 9:00 and 17:00 on weekdays; new items (grid click, **+ Create**, **C**) open as the type of the last item created (Event with its Calendar, Task with its List, or Appointment schedule), **Shift+click** Create for the menu; **3** / **2** to go to the next / previous period; **E** for Month view. | `https://calendar.google.com/*`                                     |
| **Google Calendar Timetable** | Colors the hour cells of the Day, Week and custom-day (e.g. 4 days) views with a weekly timetable of Subjects; **Shift+T** opens a dialog to create, edit and delete Subjects (name, weekdays, start/end time, color) and set the tint opacity for all of them. | `https://calendar.google.com/*` |
| **W3Schools Next/Previous Shortcuts** | **D** to go to the Next page; **S** to go to the Previous page.                                          | `https://www.w3schools.com/*`                                       |
| **Gmail Utils**                   | **T** to search all emails from the sender of the open message; **G P/O/U/F** to jump to the Promotions/Social/Updates/Forums inbox tabs; **Cmd+U** to click Unsubscribe on the open message; **Cmd+.** to toggle the left sidebar; **Shift+S** to toggle split pane mode; **G G** or **1** / **Shift+G** to open the first / last conversation in the list; **2** / **3** for the newer / older conversation (same as **K** / **J**). | `https://mail.google.com/*`                                          |
| **Google Utils**                  | **G** to show the top search bar (even when scrolled away), focus the search box and select its text for a quick new search. | `https://www.google.com/`, `https://www.google.com/search*`          |

