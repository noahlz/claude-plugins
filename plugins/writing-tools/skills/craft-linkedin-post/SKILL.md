---
name: craft-linkedin-post
description: Draft, review, and iterate a LinkedIn post from an outline.
user-invocable: true
---

## Workflow

1. Check the outline for angle, audience, and examples. Ask only for what is missing, and wait for the answer before drafting.
2. Draft the post. Output in full.
3. Review the draft per [Review](#review). Output the feedback. Ask direction. Do NOT revise yet.
4. Revise passage-by-passage — original and revised side by side, pause after each; do not continue until approved:

| Response | Action |
|----------|--------|
| "original" | Keep as-is |
| "revised" | Use your version |
| "mix" / tweaks | Combine elements |
| Direct wording | Use verbatim |

5. Assemble the final post and output it in full.
6. Offer a final review per [Review](#review). Output findings; let the user decide.

## Review

Read the draft as a LinkedIn user scrolling past it, ignoring the intent behind your own wording. Be direct, not flattering. Give feedback only, no rewrites.

| Dimension | Key question |
|---|---|
| Hook strength | Does the opening line earn the scroll-stop? |
| Clarity | Is the core idea immediate, or does it take too long to arrive? |
| Mobile structure | Short paragraphs, no markdown, scannable on a phone? |
| Authenticity | Real person or AI-polished filler? Flag generic "thought leader" language. |
| Engagement potential | Does it invite a reaction, comment, or share, or just end? |

Output:

1. One-paragraph gut reaction.
2. What works, with specifics.
3. What doesn't, with specifics and why.
4. Top 2–3 changes to make.

## Voice

- **Story first, conclusion second.** Open with a specific experience, draw the takeaway from it.
- **Conversational.** Rhetorical questions, parenthetical asides, sentence fragments. Not presenting — talking.
- **Self-deprecating.** Admit mistakes and false starts ("I went down that road.").
- **Opinionated.** State positions directly. No "in my experience" hedging.
- **Humor via asides.** Wry parentheticals (e.g., "stop it with the em-dashes, Claude!"). Never forced.
- **Low-key closer.** Question or casual sign-off — never a call to action.
- **No buzzwords.** No "leverage," "game-changer," "unlock," "dive deep." No listicle structure.
- **Concrete.** Name the tool, quote the error, show the config line.

## LinkedIn Constraints

| Rule | Detail |
|------|--------|
| No markdown | LinkedIn doesn't render bold, italics, or headers |
| No linked text | Raw URLs only |
| Short paragraphs | Readers skim on mobile |
| Plain bullets | Use •, -, or line breaks — not markdown lists |

## Editorial Rules

- **Preserve voice.** Don't normalize to generic "LinkedIn voice."
- **No overhauls.** Rewriting >30% of a passage means you've gone too far.
- **Verbatim wording.** When the user dictates exact words, use them.
- **One passage at a time.** Never batch approvals.
- **Keep self-deprecating humor** unless the user removes it.
- **Don't soften opinions.** Flag harsh lines — never silently tone them down.
