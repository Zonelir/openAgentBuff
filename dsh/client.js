window.__ModuleLoader__.load({
  id: '@local/agentbuff',
  factory(require) {
    // UI 经验：入口与结果分离。主入口在 conversation.input.right，
    // conversation.input.dock 只承载按需出现的预览/状态。详见 ../LESSONS.md。
    const React = require('react');
    const h = React.createElement;
    const NO_IMPROVEMENT_PREFIX = '::agentbuff-no-improvement::';
    const dict = {
      zh: {
        trigger: '优化',
        triggerTitle: '优化当前输入框中的提示词，不自动发送',
        optimizing: '优化中…',
        cancel: '取消优化',
        close: '关闭',
        apply: '采用优化稿',
        undo: '撤销',
        redo: '重做',
        before: '原文',
        after: '优化稿',
        done: '已回填，尚未发送',
        restored: '已恢复原文',
        same: '表达清晰，直接发送即可 ✨',
        noImprovement: '这次没有生成值得替换原文的版本，原文已保留。补充目标、范围或期望结果后可再试。',
        busy: '正在优化…',
        fail: '优化未完成，原文已保留。请检查模型或调整提示词。',
        note: '当前模型 · 候选稿记入会话',
        noteTitle: '使用当前模型额度，候选稿会记入会话日志',
        refs: '含引用时暂不支持整段优化',
        blocked: '无法替换当前草稿，请检查引用或重新优化。',
        long: '最多支持 12,000 个字符',
        locked: '请先采用或关闭当前优化结果',
        empty: '请先输入提示词',
        waiting: '请输入完成后再优化',
        undoTitle: '撤销优化，恢复优化前的原文',
        appliedHint: '请先撤销或发送当前优化稿',
      },
      en: {
        trigger: 'Optimize',
        triggerTitle: 'Optimize the current draft without sending it',
        optimizing: 'Optimizing…',
        cancel: 'Cancel',
        close: 'Close',
        apply: 'Use suggestion',
        undo: 'Undo',
        redo: 'Redo',
        before: 'Original',
        after: 'Suggestion',
        done: 'Applied, not sent',
        restored: 'Original restored',
        same: 'Clear and ready — send it as is ✨',
        noImprovement: 'No better version is ready to replace your original. Add the goal, scope, or expected result and try again.',
        busy: 'Optimizing…',
        fail: 'Could not optimize. Original kept. Check the model or revise your draft.',
        note: 'Current model · draft logged when optimized',
        noteTitle: 'Uses current model quota. Suggestions enter session history.',
        refs: 'Remove inline references to optimize',
        blocked: 'Cannot replace this draft. Check references or retry.',
        long: 'Up to 12,000 characters',
        locked: 'Apply or close the current suggestion first',
        empty: 'Type a prompt first',
        waiting: 'Wait for the current input to finish',
        undoTitle: 'Undo the optimization and restore the original prompt',
        appliedHint: 'Undo or send the optimized draft first',
      },
    };

    function Bolt({ size = 14 }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          'aria-hidden': true,
          style: { flex: 'none' },
        },
        h('path', { d: 'M13 2 4 14h7l-1 8 9-12h-7z', fill: 'currentColor' }),
      );
    }

    const buttonStyle = (primary, disabled) => ({
      flex: 'none',
      cursor: disabled ? 'default' : 'pointer',
      border: '1px solid var(--dsw-alias-border-l1)',
      borderRadius: 8,
      padding: '5px 10px',
      background: 'var(--dsw-alias-bg-layer-2)',
      font: 'inherit',
      fontWeight: 600,
      lineHeight: '18px',
      color:
        primary && !disabled
          ? 'var(--dsw-alias-brand-primary)'
          : 'var(--dsw-alias-label-primary)',
    });

    const dockStyle = {
      boxSizing: 'border-box',
      flex: 'none',
      overflow: 'hidden',
      margin: '0 auto',
      width:
        'calc(100% - var(--dsh-composer-side-clearance) - var(--dsh-composer-side-clearance) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset))',
      maxWidth:
        'calc(var(--dsh-composer-card-max-width) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset))',
      border: '1px solid var(--dsw-alias-border-l1)',
      borderRadius: 'var(--dsw-radius-lg, 12px)',
      background: 'var(--dsw-specific-menu, var(--dsw-alias-bg-layer-1))',
      boxShadow: 'var(--dsw-elevation-panel, 0 1px 2px rgba(0,0,0,.12))',
      color: 'var(--dsw-alias-label-secondary)',
      fontSize: 12,
      lineHeight: 1.5,
      padding: '8px 12px',
    };

    return {
      inject: ['slots', 'locale', 'remote', 'remote.commands'],
      apply(ctx) {
        ctx.locale.register('agentbuff', dict);
        const t = ctx.locale.bind('agentbuff');
        const sessions = new Map();

        function ensure(sessionId) {
          let entry = sessions.get(sessionId);
          if (!entry) {
            entry = { state: null, controller: null, listeners: new Set() };
            sessions.set(sessionId, entry);
          }
          return entry;
        }

        function notify(entry) {
          for (const listener of [...entry.listeners]) listener();
        }

        function setSessionState(sessionId, state) {
          const entry = ensure(sessionId);
          entry.state = state;
          notify(entry);
        }

        function useSessionState(sessionId) {
          const [, setTick] = React.useState(0);
          React.useEffect(() => {
            const entry = ensure(sessionId);
            const listener = () => setTick((n) => n + 1);
            entry.listeners.add(listener);
            return () => {
              entry.listeners.delete(listener);
              if (!entry.listeners.size && !entry.state && !entry.controller) {
                sessions.delete(sessionId);
              }
            };
          }, [sessionId]);
          return ensure(sessionId).state;
        }

        function cancel(sessionId) {
          const entry = sessions.get(sessionId);
          if (!entry) return;
          if (entry.controller) {
            entry.controller.abort();
            entry.controller = null;
          }
          if (entry.state) {
            entry.state = null;
            notify(entry);
          }
        }

        async function run(sessionId, draft, draftRev, reason, inputActions) {
          const entry = ensure(sessionId);
          if (entry.controller || reason) return;

          const controller = new AbortController();
          entry.controller = controller;
          setSessionState(sessionId, { rev: draftRev, draft, kind: 'busy' });
          let timer;

          try {
            const command = ctx.remote.commands.execute(
              sessionId,
              '/buff --ui ' + draft,
              [],
              controller.signal,
            );
            const timeout = new Promise((_, reject) => {
              timer = setTimeout(() => {
                controller.abort();
                reject(new Error('优化超时'));
              }, 60000);
            });
            const response = await Promise.race([command, timeout]);
            if (entry.controller !== controller) return;
            if (!response.ok) {
              setSessionState(sessionId, {
                rev: draftRev,
                draft,
                kind: 'fail',
                message: response.error?.message ? '命令执行失败：' + response.error.message : t('fail'),
              });
              return;
            }
            const result = response.value?.result ?? response.value;
            if (controller.signal.aborted) throw Error();
            if (!result) {
              setSessionState(sessionId, { rev: draftRev, draft, kind: 'fail', message: '命令未返回结果' });
              return;
            }
            if (result?.kind !== 'success') {
              setSessionState(sessionId, {
                rev: draftRev,
                draft,
                kind: 'fail',
                message: result?.text || t('fail'),
              });
              return;
            }
            if (typeof result.text === 'string' && result.text.startsWith(NO_IMPROVEMENT_PREFIX)) {
              setSessionState(sessionId, {
                rev: draftRev,
                draft,
                kind: 'same',
                message: result.text.slice(NO_IMPROVEMENT_PREFIX.length),
              });
              return;
            }
            if (!result.text) {
              setSessionState(sessionId, { rev: draftRev, draft, kind: 'same' });
              return;
            }

            entry.applying = true;
            const ok = inputActions.insertText(result.text, {
              start: 0,
              end: draft.length,
              draftRev,
            });
            if (!ok) {
              entry.applying = false;
              setSessionState(sessionId, { rev: draftRev, draft, kind: 'blocked' });
              return;
            }
            inputActions.persistDraft();
            const nextRev = inputActions.captureInsertion().draftRev;
            setSessionState(sessionId, {
              kind: 'applied',
              draft: result.text,
              original: draft,
              optimized: result.text,
              rev: nextRev,
            });
            entry.applying = false;
          } catch (error) {
            entry.applying = false;
            if (entry.controller === controller) {
              setSessionState(sessionId, {
                rev: draftRev,
                draft,
                kind: 'fail',
                message: error instanceof Error && error.message ? '优化失败：' + error.message : t('fail'),
              });
            }
          } finally {
            clearTimeout(timer);
            if (entry.controller === controller) entry.controller = null;
          }
        }

        function restoreOriginal(sessionId, input, inputActions) {
          const entry = sessions.get(sessionId);
          const view = entry?.state;
          if (!view || view.kind !== 'applied') return;
          const ok = inputActions.insertText(view.original, {
            start: 0,
            end: input.draft.length,
            draftRev: input.draftRev,
          });
          if (!ok) {
            setSessionState(sessionId, { ...view, kind: 'blocked' });
            return;
          }
          inputActions.persistDraft();
          entry.state = null;
          entry.controller = null;
          notify(entry);
        }

        function Trigger({ sessionId, useInput, inputActions }) {
          const input = useInput((s) => s);
          const state = useSessionState(sessionId);
          const entry = ensure(sessionId);

          React.useEffect(() => () => cancel(sessionId), [sessionId]);
          React.useEffect(() => {
            if (!state) return;
            if (state.kind === 'applied') {
              if (!input.draft.trim() || input.phase !== 'plain' || input.draft === state.original) {
                cancel(sessionId);
              }
              return;
            }
            if (state.draft !== input.draft || input.phase !== 'plain') {
              if (entry.applying) return;
              cancel(sessionId);
            }
          }, [state?.draft, input.draft, input.phase, sessionId]);

          const empty = !input.draft.trim();
          const waiting = input.phase !== 'plain';
          const reason = empty
            ? ''
            : input.occurrences.length
              ? t('refs')
              : input.draft.length > 12000
                ? t('long')
                : '';
          const busy = state?.kind === 'busy';
          const undoAvailable =
            state?.kind === 'applied'
            && input.phase === 'plain'
            && input.draft.trim().length > 0
            && input.draft !== state.original;
          const disabled = empty || waiting || !!reason;
          const title = empty
            ? t('empty')
            : waiting
              ? t('waiting')
              : reason || (busy ? t('cancel') : t('triggerTitle'));

          const optimizeButton = h(
            'button',
            {
              type: 'button',
              disabled,
              title,
              'aria-label': title,
              onClick: () => {
                if (busy) {
                  cancel(sessionId);
                  return;
                }
                run(sessionId, input.draft, input.draftRev, reason, inputActions);
              },
              style: {
                flex: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                height: 28,
                padding: '0 8px',
                border: '1px solid var(--dsw-alias-border-l1)',
                borderRadius: 8,
                background: 'transparent',
                color: disabled
                  ? 'var(--dsw-alias-label-secondary)'
                  : 'var(--dsw-alias-brand-primary)',
                cursor: disabled ? 'default' : 'pointer',
                font: 'inherit',
                fontSize: 12,
                fontWeight: 600,
                lineHeight: '18px',
                whiteSpace: 'nowrap',
              },
            },
            h(Bolt, { size: 14 }),
            h('span', null, busy ? t('cancel') : t('trigger')),
          );
          const undoButton = undoAvailable
            ? h(
                'button',
                {
                  type: 'button',
                  title: t('undoTitle'),
                  'aria-label': t('undoTitle'),
                  onClick: () => restoreOriginal(sessionId, input, inputActions),
                  style: {
                    flex: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    height: 28,
                    padding: '0 8px',
                    border: '1px solid var(--dsw-alias-border-l1)',
                    borderRadius: 8,
                    background: 'transparent',
                    color: 'var(--dsw-alias-label-primary)',
                    cursor: 'pointer',
                    font: 'inherit',
                    fontSize: 12,
                    fontWeight: 600,
                    lineHeight: '18px',
                    whiteSpace: 'nowrap',
                  },
                },
                t('undo'),
              )
            : null;
          return h(React.Fragment, null, undoButton, optimizeButton);
        }

        function Result({ sessionId, input }) {
          const state = useSessionState(sessionId);
          const view = state && state.draft === input.draft ? state : null;
          if (!view || !input.draft.trim() || input.phase !== 'plain') return null;
          if (view.kind === 'applied' || view.kind === 'busy') return null;

          const failed = view.kind === 'fail' || view.kind === 'blocked';
          const statusText = view.message || t(view.kind);

          return h(
            'section',
            { 'aria-label': 'AgentBuff', style: dockStyle },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: 8, minHeight: 28 } },
              h(
                'strong',
                {
                  style: {
                    flex: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 13,
                    fontWeight: 600,
                    color: 'var(--dsw-alias-label-primary)',
                  },
                },
                h(Bolt, { size: 14 }),
                h('span', null, 'AgentBuff'),
              ),
              h(
                'span',
                {
                  role: 'status',
                  title: statusText,
                  style: {
                    flex: '1 1 0',
                    minWidth: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    color: failed ? 'var(--dsw-alias-state-error-primary)' : undefined,
                  },
                },
                statusText,
              ),
              h(
                'button',
                {
                  type: 'button',
                  onClick: () => cancel(sessionId),
                  style: buttonStyle(false, false),
                },
                t('close'),
              ),
            ),
          );
        }

        ctx.slots.inject('conversation.input.right', () =>
          ctx.slots.register(
            { name: 'conversation.input.right', id: 'agentbuff-trigger', order: 20 },
            (props) => h(Trigger, { ...props, key: props.sessionId }),
          ),
        );
        ctx.slots.inject('conversation.input.dock', () =>
          ctx.slots.register(
            { name: 'conversation.input.dock', id: 'agentbuff-result', order: 30 },
            (props) => h(Result, { ...props, key: props.sessionId }),
          ),
        );
      },
    };
  },
});
