# Motion design foundation

Keep motion short, quiet and tied to a real interface change. Preserve AjoNova's dark/gold visual direction. Use opacity and transforms for entrances; avoid layout animation, bounce, perpetual decorative movement, amount counting and simulated transaction progress.

| Purpose | Duration | Treatment |
| --- | --- | --- |
| Hover and press feedback | 140 ms | Color, border and a restrained button lift |
| Rows and toasts | 240 ms | Fade with 8 px vertical travel |
| Workspace view entrance | 360 ms | Fade and rise; cards stagger by 40 ms |
| Dialog entrance | 280 ms | 12 px rise and scale from 0.985 |
| Backdrop | 180 ms | Opacity only |
| Confirmed contribution ring update | 500 ms | Interpolate the actual stroke value |

Implementation lives in `app/motion.css`; timing and easing use shared CSS custom properties. View entrances run on mounting a tab. Polling keeps the existing elements mounted, so it does not restart entrances. The layer does not delay navigation, signing, validation or transaction confirmation. Keyboard focus styling remains immediate.

`prefers-reduced-motion: reduce` disables animations, transitions and hover movement entirely. Entrance motion is enabled only with an explicit no-preference media query; all content remains visible without animation support.

This first iteration covers entrances and interaction feedback. Exit choreography is deliberately deferred until it can be integrated with dialog focus restoration and mounting safely. Keep motion work local until approved for publishing.
