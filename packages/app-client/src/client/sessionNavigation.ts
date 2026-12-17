import { createSessionRoute } from './sessionRoute';
import { createSessionSelection, type SessionSelectionDeps } from './sessionSelection';
export function createSessionNavigation(
  deps: Omit<SessionSelectionDeps, 'writeSessionUrl'>,
) {
  const sessionSelection = createSessionSelection({
    ...deps,
    writeSessionUrl: (sessionId, mode, source) => sessionRoute.writeSessionUrl(sessionId, mode, source),
  });
  const sessionRoute = createSessionRoute( {
    boundTaskSource: sessionSelection.boundTaskSource,
    openTaskSession: sessionSelection.openTaskSession,
    beginNavigation: sessionSelection.beginNavigation,
    isCurrentNavigation: sessionSelection.isCurrentNavigation,
    selectSession: sessionSelection.selectSession,
    fetchSessionIntoList: sessionSelection.fetchSessionIntoList,
    setActiveSessionId: deps.setActiveSessionId,
  });
  return { sessionSelection, sessionRoute };
}
