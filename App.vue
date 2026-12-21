<script>
	import initUniIdPages from '@/uni_modules/uni-id-pages/init.js'

	export default {
		onLaunch: function() {
			console.log('App Launch')
			initUniIdPages()
			// #ifdef H5
			// selector picker 弹出层隐藏「取消/完成」后，点选项即确认提交
			document.addEventListener('click', function (event) {
				const item = event.target && event.target.closest ? event.target.closest('.uni-picker-item') : null
				if (!item) return
				const container = item.closest('.uni-picker-container')
				if (!container || !container.classList.contains('uni-selector-select')) return
				if (getComputedStyle(container).display === 'none') return
				const confirm = container.querySelector('.uni-picker-action-confirm')
				if (confirm) setTimeout(function () { confirm.click() }, 0)
			}, false)
			// #endif
		},
		onShow: function() {
			console.log('App Show')
		},
		onHide: function() {
			console.log('App Hide')
		}
	}
</script>

<style>
	/* ── 全局设计令牌：对齐「研序浅色工作台」demo（薄荷水波主题）── */
	:root {
		color-scheme: light;
		font: 14px/1.5 "Geist", "Inter", "Microsoft YaHei UI", "PingFang SC", sans-serif;
		color: #172622;
		background: #fbfcf9;
		--ink: #172622;
		--muted: #40544e;
		--line: #d0dbd5;
		--paper: #ffffff;
		--accent: #176d60;
		--accent-strong: #104e44;
		--soft: #e9f5ef;
		--danger: #953d51;
		--warn: #886020;
		--edge: #526961;
		--waiting-edge: #8a5e25;
		--page: #fbfcf9;
		--sidebar: #f8fbf8;
		--raised: #f6faf6;
		--canvas: #f3f6f4;
		--border-soft: #e2ebe6;
		--border-strong: #acc0b6;
		--accent-line: #a9caba;
		--accent-border: #c9e1d4;
		--soft-hover: #d9eddf;
		--on-accent: #ffffff;
		--port: #326b5c;
		--glow: #83c5aa77;
		--progress-track: #e3ede8;
		--danger-bg: #fff1f4;
		--danger-hover: #fce3eb;
		--danger-line: #ecccd5;
		--waiting-line: #d6be96;
		--state-neutral-bg: #eef3ef;
		--state-neutral-ink: #55655e;
		--state-pass-bg: #e3f3e9;
		--state-pass-ink: #29664e;
		--state-review-bg: #edf2ff;
		--state-review-ink: #465a9a;
		--state-wait-bg: #f8efdf;
		--state-wait-ink: #835a24;
		--state-active-bg: #e7f5f7;
		--state-active-ink: #2f6375;
		--state-changes-bg: #faedf1;
		--state-changes-ink: #97455d;
		--graph-font: "Noto Sans SC", "Microsoft YaHei UI", "PingFang SC", sans-serif;
		--numbers: "Geist", "Inter", "Microsoft YaHei UI", sans-serif;
	}

	page {
		background-color: #fbfcf9;
		color: #172622;
		font-family: "Geist", "Inter", "Noto Sans SC", "Microsoft YaHei UI", "PingFang SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
		-webkit-font-smoothing: antialiased;
		text-rendering: optimizeLegibility;
	}

	*, *::before, *::after { box-sizing: border-box; }
	button { cursor: pointer; white-space: nowrap; }
	button:disabled { cursor: not-allowed; opacity: .48; }
	:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
	[hidden] { display: none !important; }

	/* ── 状态标签（对齐 demo 的 .tag）── */
	.tag {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		white-space: nowrap;
		padding: 1px 5px;
		border-radius: 4px;
		color: var(--state-neutral-ink);
		background: var(--state-neutral-bg);
		font-size: 11px;
		font-weight: 680;
	}
	.tag::before { content: ""; display: block; width: 4px; height: 4px; border-radius: 50%; background: currentColor; }
	.tag.approved { background: var(--state-pass-bg); color: var(--state-pass-ink); }
	.tag.pending_review, .tag.recheck { background: var(--state-review-bg); color: var(--state-review-ink); }
	.tag.waiting, .tag.scheduled { background: var(--state-wait-bg); color: var(--state-wait-ink); }
	.tag.in_progress, .tag.ready { background: var(--state-active-bg); color: var(--state-active-ink); }
	.tag.changes_requested { background: var(--state-changes-bg); color: var(--state-changes-ink); }

	/* ── 按钮（对齐 demo 的 primary/secondary/danger）── */
	.primary, .secondary, .danger {
		border: 1px solid var(--line);
		border-radius: 6px;
		background: var(--paper);
		padding: 5px 9px;
		font-size: 13px;
		font-weight: 650;
		color: var(--ink);
	}
	.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
	.primary:hover { background: var(--accent-strong); }
	.secondary:hover:not(:disabled) { background: var(--soft); color: var(--accent-strong); }
	.danger { background: var(--danger-bg); border-color: var(--danger-line); color: var(--danger); }
	.danger:hover { background: var(--danger-hover); }
	.text-button { background: transparent; padding: 3px 0; border: 0; color: var(--accent); font-size: 13px; }
	.text-button:hover:not(:disabled) { text-decoration: underline; }
	.danger-text { color: var(--danger); }
	.muted { color: var(--muted); line-height: 1.6; }
	.empty { padding: 16px 8px; font-size: 12px; color: var(--muted); }
</style>
