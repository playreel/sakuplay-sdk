# Game startup messages

| Sender                  | Message                                                                       | Host behavior                                                                                       |
| ----------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Game SDK                | `{ sakuplay: 1, type: 'loadingProgress', fraction }`                          | Accept a finite number from 0 through 1 from the Game message source. This notice gets no response. |
| Game SDK                | `{ sakuplay: 1, type: 'ready', id, params: {} }`                              | Mark the Game as ready and acknowledge the request.                                                 |
| Asset loader            | `{ type: 'load.progress', loaded, total, files, done, cached, listVersion? }` | Update the first-open byte bar and record a completed download when a list version is present.      |
| Background asset loader | `{ type: 'load.plan', packageBytes, total }`                                  | Offer the full package size and the asset bytes to mobile for approval before fetching assets.      |
| Mobile WebView observer | `{ type: 'startup.resource', bytes }`                                         | Accept a positive safe integer as cumulative resource bytes for the repeat-open estimate.           |

The Host treats startup fractions and resource bytes as untrusted display input. A fraction of 1 has no effect on readiness or Game Data.
