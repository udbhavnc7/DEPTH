# Motion and interaction budget

| Transition | Default | Reduced motion | Reason |
| --- | --- | --- | --- |
| Open proof | 180 ms translate 12 px and fade | Instant focus | Reveal context |
| Compare | 160 ms fade between panels | Immediate replacement | Keep release change legible |
| Save | 120 ms check mark | Persistent text | Confirm durable write |
| Highlight | 180 ms background fade | Static margin marker | Locate quoted text |
| Search pending | Static placeholder after 200 ms | Same | Avoid flashing on quick results |

Begin with CSS opacity and transform. Use Motion only for a measured interaction CSS cannot express well. Do not animate a verdict while evidence is pending. Preserve selection when copy or context menus open. Treat reduced-motion and background states as stop signals. Never use WebGL in the reading surface.

Measure frames and energy with scrolling, a keyboard transition and a long code sample on the baseline devices. Disable decorative effects before removing content. Avoid haptics for every tap. A successful durable save may trigger one platform-standard response if enabled.
