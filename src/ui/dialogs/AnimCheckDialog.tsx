// Animation ▸ Check animation: what is wrong with this page's playlist and arrow animation, with a fix for each
// problem that has one. The list comes from lint/playAudit (the same checks the AI uses); nothing changes until a
// fix is pressed, and each fix is one undo step.
import { useMemo } from 'react';
import { useDoc } from '../../store/docStore';
import { useUI } from '../../store/uiStore';
import * as cmd from '../../store/commands';
import { checkAnimation, FIX_ALL } from '../../lint/playAudit';
import { Modal } from './Modal';

export function AnimCheckDialog() {
  const doc = useDoc((s) => s.doc);
  const report = useUI((s) => s.playlistReport);
  const issues = useMemo(() => checkAnimation(doc), [doc]);
  const fixable = issues.filter((i) => i.fix && FIX_ALL.includes(i.rule));
  const hasPlaylist = issues.length > 0 || doc.elements.some((e) => e.type === 'connector' && !!e.seq?.on && !!e.seq.f);
  const conflicts = report?.conflicts ?? [];
  const converted = report && (report.refs || report.stripped.length);
  return (
    <Modal title="Check animation" wide footer={<>
      <button className="btn" style={{ marginRight: 'auto' }} disabled={!fixable.length} title="Close the empty steps and fit the loop to the playlist (one undo step). The other fixes change what plays or a label, so use their own buttons." data-testid="anim-fix-all" onClick={() => cmd.fixAllAnimationProblems()}>Fix all</button>
      <button className="btn" onClick={() => useUI.getState().openDialog(null)}>Close</button>
    </>}>
      <p className="note">
        Checks the playlist (which arrows light up, and in what order) and the arrows’ animation on this page. Nothing changes until you press a fix. Fix all only closes empty steps and fits the loop; the other fixes have their own buttons.
      </p>
      {converted && report && (
        <div className="anim-report" data-testid="anim-report">
          <p className="note">
            This file was saved before the play order moved to arrow numbers. It was converted when opened: {report.refs} arrow{report.refs === 1 ? '' : 's'} numbered
            {report.stripped.length ? `, ${report.stripped.length} step number${report.stripped.length === 1 ? '' : 's'} removed from labels` : ''}.
            <button className="link-btn" onClick={() => useUI.getState().setPlaylistReport(null)}> Dismiss</button>
          </p>
          {conflicts.length > 0 && <ul>{conflicts.map((c, i) => <li key={i} className="sev-warning">{c}</li>)}</ul>}
        </div>
      )}
      {!hasPlaylist && <p className="note">No arrows are in a playlist yet. Animation ▸ Set play order… or Play in label order makes one.</p>}
      {hasPlaylist && !issues.length && <p className="note" data-testid="anim-clean">Nothing to fix: the playlist and the arrows’ animation look right.</p>}
      {issues.length > 0 && (
        <ul className="anim-issues" data-testid="anim-issues">
          {issues.map((i, k) => (
            <li key={`${i.rule}-${k}`} className={`anim-issue sev-${i.severity}`}>
              <span className="anim-msg">{i.message}</span>
              <span className="anim-actions">
                <button className="btn small" disabled={!i.ids.length} title={i.ids.length ? 'Select the arrows on the canvas' : 'Nothing on the canvas to show'} onClick={() => cmd.focusItems(i.ids)}>Show</button>
                {i.fix && <button className="btn small primary" data-testid={`anim-fix-${i.rule}`} onClick={() => cmd.fixAnimationProblem(i)}>{i.fix}</button>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
