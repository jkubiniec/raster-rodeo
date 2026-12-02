# Raster Rodeo development team

The main Codex session coordinates work. For a motion or export change, delegate to the relevant named agents below. Assign one editor to each shared file, particularly `dist/studio.js`, and give the reviewers the revision and source clip the editor used.

```text
Main session
├── motion_engineer    Tracking, choreography and rendering
├── footage_reviewer   Independent source-to-print comparison
├── mobile_export      iPhone sequencing, playback and sharing
└── gallery_release    Gallery, credits and publication
```

**Dispatch a role.** Read its file in `.codex/agents/`. If the client accepts named roles, select the matching name. If the spawn tool accepts a task name and a message, use the role name as the task name and include its `developer_instructions`, the repository path and the concrete assignment in the message. Pass a configured model when the tool supports it. This also works for a child that starts without the parent conversation.

**For a tracking regression**, have `footage_reviewer` find the first bad timestamp while `motion_engineer` traces the corresponding frame transition. The engineer hands a candidate to the reviewer, who reruns the same shot through its final frame. Send an accepted candidate to `mobile_export` for playback and export checks. `gallery_release` can prepare captions and source credits in parallel, then render against that exact candidate.

**For a release**, run `node --test tests/*.test.cjs` from the repository root. Use `python3 -m http.server 8000 --directory dist` to run the studio locally. Each participating agent reports the revision, what they actually tested and what remains uncertain. The main session integrates the work and gives the release agent the intended revision and publication destinations from the user's request.

For example, ask Codex to use the team to investigate a clip where the singer's raised hand disappears after the first turn. Specify the clip or gallery study and the time if you know it.
