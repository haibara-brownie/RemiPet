'use strict';
// Pure fields from the supplied hook adapter. No transport, tty lookup or transcript access.
const { detectEmotion }=require('./states');
const EVENT_STATE = {
  SessionStart: 'idle',
  SessionEnd: 'idle',        // 特判:core 里按 event 删除会话
  UserPromptSubmit: 'thinking',
  PreToolUse: 'working',
  PostToolUse: 'working',
  SubagentStop: 'working',
  Stop: 'done',
  StopFailure: 'error',
  Notification: 'waiting',
  PreCompact: 'compacting',
  PostCompact: 'thinking',
};

function buildBody(event, p) {
  const state = EVENT_STATE[event];
  if (!state) return null;
  if (typeof p.session_id !== 'string' || !p.session_id) return null;

  const body = { state, event, session_id: p.session_id };
  if (typeof p.cwd === 'string' && p.cwd) body.cwd = p.cwd;
  if (typeof p.tool_name === 'string' && p.tool_name) body.tool_name = p.tool_name;
  if (typeof p.message === 'string' && p.message) body.message = p.message;
  if (event === 'SessionStart' && typeof p.source === 'string') body.source = p.source;
  if (event === 'StopFailure') {
    const t = p.api_error_type || p.error || p.reason;
    if (typeof t === 'string' && t) body.error_type = t;
  }

  if (event === 'UserPromptSubmit') {
    const emo = detectEmotion(p.prompt);
    if (emo) body.emotion = emo;
  }

  return body;
}
module.exports={buildBody,EVENT_STATE};
