// ==UserScript==
// @name         Study4 TOEIC Reading & Part 5 Helper (Speed Drill, Retry & Anki)
// @namespace    https://github.com/GiapKun/study4-audio-helper
// @version      1.2.0
// @description  Trợ thủ luyện Reading TOEIC (Part 5, 6, 7) trên Study4: Đồng hồ 25s/câu, Phím tắt chọn A/B/C/D tự qua câu, Lọc & Che đáp án làm lại câu sai, Bôi đen từ vựng đẩy 1-click vào Anki.
// @author       GiapKun
// @match        https://study4.com/tests/*
// @match        https://*.study4.com/tests/*
// @downloadURL  https://raw.githubusercontent.com/GiapKun/study4-audio-helper/main/scripts/reading-part5-helper/study4-toeic-reading.user.js
// @updateURL    https://raw.githubusercontent.com/GiapKun/study4-audio-helper/main/scripts/reading-part5-helper/study4-toeic-reading.user.js
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    if (window.__s4ReadingHelperCleanup) {
        try { window.__s4ReadingHelperCleanup(); } catch (e) {}
    }

    // ==================== CẤU HÌNH ====================
    const CONFIG = {
        warnSec: 20,           // Từ 20s chuyển sang màu cam
        dangerSec: 30,         // Từ 30s chuyển sang màu đỏ nhấp nháy
        timerRunning: true,
        autoNextOnKey: true,   // Bấm phím A/B/C/D tự động cuộn xuống câu tiếp theo
        blindRetry: false,     // Chế độ che đáp án đúng trên trang Giải chi tiết để tự làm lại
        filterMode: 'all',     // 'all' | 'wrong' (Sai + Chưa làm) | 'correct'
        ankiUrl: 'http://127.0.0.1:8765',
        ankiDeck: localStorage.getItem('s4_anki_deck') || 'Default',
        ankiModel: localStorage.getItem('s4_anki_model') || 'Basic',
    };

    let activeQuestion = null;
    let elapsedDeciSec = 0; // Đếm theo 0.1 giây
    let timerInterval = null;
    let currentSelectionInfo = null;
    let flushedDeci = 0; // Phần thời gian của câu hiện tại đã được ghi vào bộ nhớ

    // ==================== 1. CSS GIAO DIỆN ====================
    const styleEl = document.createElement('style');
    styleEl.id = 's4-reading-helper-styles';
    styleEl.textContent = `
        /* Thanh điều khiển nổi gọn nhẹ */
        #s4-reading-bar {
            position: fixed;
            bottom: 16px;
            left: 50%;
            transform: translateX(-50%);
            z-index: 99990;
            background: #0f172a;
            color: #f8fafc;
            border: 1px solid #334155;
            border-radius: 12px;
            padding: 8px 14px;
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 8px;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 12.5px;
            box-shadow: 0 10px 25px rgba(0, 0, 0, 0.28);
            max-width: 96vw;
        }
        #s4-reading-bar.is-minimized .s4-rb-content {
            display: none !important;
        }
        .s4-rb-content {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 8px;
        }
        .s4-rb-btn {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 5px 9px;
            border-radius: 6px;
            border: 1px solid #475569;
            background: #1e293b;
            color: #e2e8f0;
            font-size: 12px;
            font-weight: 500;
            cursor: pointer;
            user-select: none;
            transition: all 0.15s;
        }
        .s4-rb-btn:hover { background: #334155; }
        .s4-rb-btn.is-active { background: #2563eb; border-color: #3b82f6; color: #fff; }
        .s4-rb-select {
            padding: 4px 8px;
            border-radius: 6px;
            border: 1px solid #475569;
            background: #1e293b;
            color: #f8fafc;
            font-size: 12px;
            height: 28px;
        }
        .s4-rb-sep { width: 1px; height: 20px; background: #334155; }

        /* Đồng hồ Pacing 25s/câu */
        .s4-timer-badge {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 4px 10px;
            border-radius: 999px;
            font-weight: 700;
            font-size: 13px;
            font-variant-numeric: tabular-nums;
            background: #065f46;
            color: #ecfdf5;
            border: 1px solid #10b981;
            cursor: pointer;
        }
        .s4-timer-badge.is-warn {
            background: #92400e;
            color: #fffbeb;
            border-color: #f59e0b;
        }
        .s4-timer-badge.is-danger {
            background: #991b1b;
            color: #fef2f2;
            border-color: #ef4444;
            animation: s4-pulse 0.8s infinite alternate;
        }
        @keyframes s4-pulse {
            from { transform: scale(1); }
            to { transform: scale(1.06); }
        }

        /* Viền nổi bật cho câu hỏi đang đứng */
        .question-wrapper.s4-active-q,
        .question-item-wrapper.s4-active-q {
            outline: 2px solid #3b82f6 !important;
            outline-offset: 4px;
            border-radius: 8px;
            background-color: rgba(59, 130, 246, 0.03) !important;
        }

        /* Chế độ Blind Retry (Che đáp án đúng trên trang Giải chi tiết để tự chọn lại) */
        body.s4-blind-retry .question-wrapper:not(.s4-revealed) .question-number.correct strong,
        body.s4-blind-retry .question-wrapper:not(.s4-revealed) .question-number.wrong strong {
            background-color: #e0f2fe !important;
            color: #0284c7 !important;
            border-color: transparent !important;
        }
        body.s4-blind-retry .question-wrapper:not(.s4-revealed) input[type="radio"].correct + .form-check-label,
        body.s4-blind-retry .question-wrapper:not(.s4-revealed) input[type="radio"].wrong + .form-check-label {
            background-color: transparent !important;
            color: inherit !important;
            font-weight: normal !important;
        }
        body.s4-blind-retry .question-wrapper:not(.s4-revealed) input[type="radio"] {
            opacity: 0.25;
        }
        body.s4-blind-retry .question-wrapper:not(.s4-revealed) .text-answerkey,
        body.s4-blind-retry .question-wrapper:not(.s4-revealed) .text-success,
        body.s4-blind-retry .question-wrapper:not(.s4-revealed) .text-correct,
        body.s4-blind-retry .question-wrapper:not(.s4-revealed) .text-wrong,
        body.s4-blind-retry .question-wrapper:not(.s4-revealed) .question-explanation-wrapper,
        body.s4-blind-retry .question-wrapper:not(.s4-revealed) .collapse.show {
            display: none !important;
        }
        body.s4-blind-retry .question-wrapper .form-check {
            cursor: pointer;
            padding: 4px 8px;
            border-radius: 6px;
            transition: background 0.15s;
        }
        body.s4-blind-retry .question-wrapper .form-check:hover {
            background: rgba(37, 99, 235, 0.08);
        }
        .s4-retry-feedback {
            margin-top: 6px;
            padding: 6px 10px;
            border-radius: 6px;
            font-size: 13px;
            font-weight: 600;
        }
        .s4-retry-feedback.is-ok {
            background: #dcfce7;
            color: #166534;
            border: 1px solid #86efac;
        }
        .s4-retry-feedback.is-err {
            background: #fee2e2;
            color: #991b1b;
            border: 1px solid #fca5a5;
        }

        /* Nút nổi +Anki khi bôi đen từ vựng */
        #s4-anki-SelectionBtn {
            position: fixed;
            z-index: 99998;
            display: none;
            background: #2563eb;
            color: #fff;
            border: 1px solid #1d4ed8;
            border-radius: 6px;
            padding: 4px 10px;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            box-shadow: 0 4px 12px rgba(37, 99, 235, 0.35);
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }
        #s4-anki-SelectionBtn:hover { background: #1d4ed8; }

        /* Modal tạo thẻ Anki nhanh */
        #s4-anki-modal-backdrop {
            position: fixed;
            inset: 0;
            background: rgba(15, 23, 42, 0.55);
            z-index: 99999;
            display: none;
            align-items: center;
            justify-content: center;
            padding: 16px;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }
        #s4-anki-modal-backdrop.is-open { display: flex; }
        .s4-anki-modal {
            background: #fff;
            color: #0f172a;
            width: 100%;
            max-width: 520px;
            border-radius: 12px;
            padding: 18px 20px;
            box-shadow: 0 20px 40px rgba(0, 0, 0, 0.3);
        }
        .s4-anki-field { margin-bottom: 12px; }
        .s4-anki-field label {
            display: block;
            font-size: 12px;
            font-weight: 600;
            color: #475569;
            margin-bottom: 4px;
        }
        .s4-anki-input, .s4-anki-textarea, .s4-anki-select {
            width: 100%;
            padding: 7px 10px;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            font-size: 13.5px;
            color: #0f172a;
            box-sizing: border-box;
        }
        .s4-anki-textarea { min-height: 68px; resize: vertical; line-height: 1.45; }
    `;
    document.head.appendChild(styleEl);

    // ==================== 2. QUẢN LÝ DANH SÁCH CÂU HỎI & PACING TIMER ====================
    const getVisibleQuestions = () => {
        return Array.from(document.querySelectorAll('.question-wrapper'))
            .filter(q => q.offsetParent !== null);
    };

    const getQuestionNumberText = (qEl) => {
        const numEl = qEl?.querySelector('.question-number strong, .question-number');
        return numEl ? numEl.textContent.trim() : '?';
    };

    const updateTimerUI = () => {
        const badge = document.getElementById('s4-rb-timer');
        if (!badge) return;
        const sec = (elapsedDeciSec / 10).toFixed(1);
        const qNum = activeQuestion ? `Câu ${getQuestionNumberText(activeQuestion)}` : 'Chưa chọn câu';
        badge.textContent = `⏱️ ${qNum}: ${sec}s`;
        badge.classList.toggle('is-warn', elapsedDeciSec >= CONFIG.warnSec * 10 && elapsedDeciSec < CONFIG.dangerSec * 10);
        badge.classList.toggle('is-danger', elapsedDeciSec >= CONFIG.dangerSec * 10);
    };

    const setActiveQuestion = (qEl, shouldScroll = false) => {
        if (!qEl) return;
        if (activeQuestion !== qEl) {
            flushTime();
            if (activeQuestion) activeQuestion.classList.remove('s4-active-q');
            activeQuestion = qEl;
            activeQuestion.classList.add('s4-active-q');
            elapsedDeciSec = 0;
            flushedDeci = 0;
            updateTimerUI();
        }
        if (shouldScroll) {
            qEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    };

    const moveQuestion = (delta) => {
        const list = getVisibleQuestions();
        if (list.length === 0) return;
        const idx = activeQuestion ? list.indexOf(activeQuestion) : -1;
        const nextIdx = idx === -1 ? 0 : Math.min(list.length - 1, Math.max(0, idx + delta));
        setActiveQuestion(list[nextIdx], true);
    };

    // ==================== 3. LỌC CÂU SAI & CHẾ ĐỘ BLIND RETRY ====================
    const applyQuestionFilter = () => {
        const allQuestions = document.querySelectorAll('.question-wrapper');
        let shownCount = 0;

        allQuestions.forEach(q => {
            const numBadge = q.querySelector('.question-number');
            const isCorrect = numBadge?.classList.contains('correct') || !!q.querySelector('input[type="radio"].correct:checked');
            const isWrong = numBadge?.classList.contains('wrong') || !isCorrect;

            let show = true;
            if (CONFIG.filterMode === 'wrong') show = isWrong;
            else if (CONFIG.filterMode === 'correct') show = isCorrect;

            const wrapper = q.closest('.question-item-wrapper') || q;
            wrapper.style.display = show ? '' : 'none';
            if (show) shownCount++;
        });

        const countEl = document.getElementById('s4-rb-count');
        if (countEl) countEl.textContent = `${shownCount}/${allQuestions.length} câu`;
    };

    // Kiểm tra đáp án khi người dùng chọn 1 phương án (A/B/C/D)
    const selectOptionOnActiveQuestion = (optionIndex) => {
        if (!activeQuestion) {
            const first = getVisibleQuestions()[0];
            if (first) setActiveQuestion(first, false);
            else return;
        }

        const checks = activeQuestion.querySelectorAll('.form-check');
        if (!checks || optionIndex < 0 || optionIndex >= checks.length) return;

        const targetCheck = checks[optionIndex];
        const radio = targetCheck.querySelector('input[type="radio"]');

        // Nếu đang ở chế độ Blind Retry trên trang Giải chi tiết
        if (CONFIG.blindRetry) {
            handleBlindRetryAttempt(activeQuestion, targetCheck, radio);
            return;
        }

        // Nếu đang ở trang Làm bài thi bình thường
        if (radio && !radio.disabled) {
            radio.click();
        } else {
            const label = targetCheck.querySelector('label');
            if (label) label.click();
        }

        if (CONFIG.autoNextOnKey) {
            setTimeout(() => moveQuestion(1), 180);
        }
    };

    const handleBlindRetryAttempt = (qEl, chosenFormCheck, chosenRadio) => {
        // Tìm đáp án đúng của câu này trên trang Giải chi tiết
        let isCorrectAttempt = false;
        const chosenText = chosenFormCheck.innerText.trim();
        const chosenLetterMatch = chosenText.match(/^([A-D])\b/i);
        const chosenLetter = chosenLetterMatch ? chosenLetterMatch[1].toUpperCase() : '';

        // Cách 1: Study4 gắn class .correct vào input[type=radio] của đáp án đúng
        if (chosenRadio?.classList.contains('correct')) {
            isCorrectAttempt = true;
        } else {
            // Cách 2: Đọc từ dòng "Đáp án đúng: B" (.text-answerkey / .text-success)
            const keyEl = qEl.querySelector('.text-answerkey, .text-success, .question-explanation-wrapper');
            if (keyEl && chosenLetter) {
                const keyMatch = keyEl.innerText.match(/Đáp án đúng\s*:\s*([A-D])/i);
                if (keyMatch && keyMatch[1].toUpperCase() === chosenLetter) {
                    isCorrectAttempt = true;
                }
            }
        }

        let fb = qEl.querySelector('.s4-retry-feedback');
        if (!fb) {
            fb = document.createElement('div');
            fb.className = 's4-retry-feedback';
            const contentBox = qEl.querySelector('.question-content') || qEl;
            contentBox.appendChild(fb);
        }

        const sec = (elapsedDeciSec / 10).toFixed(1);
        if (isCorrectAttempt) {
            fb.className = 's4-retry-feedback is-ok';
            fb.innerHTML = `🎉 <b>Chính xác (${chosenLetter || 'Đúng'})!</b> Phản xạ trong <b>${sec}s</b>. Đã mở giải thích chi tiết bên dưới.`;
            qEl.classList.add('s4-revealed');
            if (CONFIG.autoNextOnKey) {
                setTimeout(() => moveQuestion(1), 900);
            }
        } else {
            fb.className = 's4-retry-feedback is-err';
            fb.innerHTML = `❌ <b>Chưa đúng (${chosenLetter || 'Sai'})!</b> Hãy thử suy nghĩ chọn lại hoặc <a href="#" data-s4-reveal="1" style="text-decoration:underline;color:#991b1b;">bấm vào đây để xem đáp án</a>.`;
            const revealLink = fb.querySelector('[data-s4-reveal]');
            if (revealLink) {
                revealLink.onclick = (ev) => {
                    ev.preventDefault();
                    qEl.classList.add('s4-revealed');
                };
            }
        }
    };

    // ==================== 4. TÍCH HỢP ANKICONNECT 1-CLICK ====================
    const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));

    const ankiInvoke = async (action, params = {}) => {
        const res = await fetch(CONFIG.ankiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, version: 6, params }),
        });
        const data = await res.json();
        if (data.error) throw new Error(data.error);
        return data.result;
    };

    // Đồng bộ AnkiWeb để thẻ mới có trên điện thoại. Lưu thêm thẻ khi đang đồng bộ thì chạy lại đúng 1 lần sau đó.
    let ankiSyncRunning = false;
    let ankiSyncQueued = false;
    const syncAnkiWeb = async () => {
        if (ankiSyncRunning) { ankiSyncQueued = true; return; }
        ankiSyncRunning = true;
        try {
            do {
                ankiSyncQueued = false;
                await ankiInvoke('sync');
            } while (ankiSyncQueued);
            showToast('☁️ Đã đồng bộ AnkiWeb, bấm Sync trên điện thoại để nhận thẻ mới');
        } catch (err) {
            showToast(`⚠️ Thẻ đã lưu trên máy tính nhưng chưa đồng bộ được (${err.message}). Mở Anki và bấm Sync nhé`, 7000);
        } finally {
            ankiSyncRunning = false;
        }
    };

    const createAnkiModalAndButton = () => {
        const selBtn = document.createElement('button');
        selBtn.id = 's4-anki-SelectionBtn';
        selBtn.type = 'button';
        selBtn.innerHTML = '🃏 +Anki / Note';
        document.body.appendChild(selBtn);

        const backdrop = document.createElement('div');
        backdrop.id = 's4-anki-modal-backdrop';
        backdrop.innerHTML = `
            <div class="s4-anki-modal">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
                    <h3 style="margin:0;font-size:16px;">🃏 Lưu Từ vựng / Collocation Part 5-7 vào Anki</h3>
                    <button type="button" class="s4-rb-btn" data-anki-act="close" style="background:#f1f5f9;color:#334155;border-color:#cbd5e1;">✖</button>
                </div>

                <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;" class="s4-anki-field">
                    <div>
                        <label>Bộ thẻ (Deck):</label>
                        <input type="text" class="s4-anki-input" id="s4-anki-deck" value="${escapeHtml(CONFIG.ankiDeck)}" placeholder="VD: TOEIC::Part 5">
                    </div>
                    <div>
                        <label>Mẫu thẻ (Note Type):</label>
                        <input type="text" class="s4-anki-input" id="s4-anki-model" value="${escapeHtml(CONFIG.ankiModel)}" placeholder="VD: Basic">
                    </div>
                </div>

                <div class="s4-anki-field">
                    <label>Mặt trước (Từ vựng / Cụm Collocation):</label>
                    <input type="text" class="s4-anki-input" id="s4-anki-front">
                </div>

                <div class="s4-anki-field">
                    <label>Câu ngữ cảnh gốc trong đề (Context / Ví dụ):</label>
                    <textarea class="s4-anki-textarea" id="s4-anki-context"></textarea>
                </div>

                <div class="s4-anki-field">
                    <label>Mặt sau (Nghĩa tiếng Việt / Giải thích ngữ pháp):</label>
                    <textarea class="s4-anki-textarea" id="s4-anki-back" placeholder="Nhập nghĩa hoặc cấu trúc ngữ pháp cần nhớ..."></textarea>
                </div>

                <div id="s4-anki-status" style="font-size:12.5px;margin-bottom:10px;"></div>

                <div style="display:flex;justify-content:flex-end;gap:8px;">
                    <button type="button" class="s4-rb-btn" data-anki-act="copy" style="background:#f1f5f9;color:#1e293b;border-color:#cbd5e1;">
                        📋 Copy Flashcard
                    </button>
                    <button type="button" class="s4-rb-btn is-active" data-anki-act="save">
                        ➕ Đẩy vào Anki (Ctrl+Enter)
                    </button>
                </div>
            </div>
        `;
        document.body.appendChild(backdrop);

        // Lưu tạm vùng bôi đen trong lúc kéo chuột (trước khi TextHighlighter của Study4 xóa range khi nhả chuột)
        let cachedSelection = { text: '', anchorEl: null, time: 0 };

        const onSelectionChange = () => {
            const sel = window.getSelection();
            const txt = sel ? sel.toString().trim() : '';
            if (txt.length >= 2 && txt.length <= 200) {
                const anchor = sel.anchorNode?.nodeType === 1 ? sel.anchorNode : sel.anchorNode?.parentElement;
                cachedSelection = {
                    text: txt,
                    anchorEl: anchor,
                    time: Date.now(),
                };
            }
        };
        document.addEventListener('selectionchange', onSelectionChange);

        // Trích xuất câu văn chứa cụm từ được bôi đen và lời giải thích
        const extractContextFromElement = (targetEl, selectedTerm) => {
            const qBox = targetEl?.closest?.('.question-wrapper, .question-item-wrapper, .context-wrapper, .question-twocols, .test-questions-wrapper, .card-body')
                || activeQuestion
                || targetEl?.parentElement;

            let contextText = '';
            let explanationText = '';

            if (qBox) {
                const qTextEl = qBox.querySelector('.question-text, .context-content');
                const expEl = qBox.querySelector('.question-explanation-wrapper, .collapse.show, .collapse');
                if (qTextEl) {
                    contextText = qTextEl.innerText.trim().replace(/\s+/g, ' ');
                }
                if (expEl) {
                    explanationText = expEl.innerText.trim();
                }
            }

            // Nếu người dùng bôi đen ngay trong phần Giải thích hoặc đoạn văn dài mà chưa lấy được câu gốc,
            // trích xuất câu văn gần nhất chứa cụm từ đó
            if (!contextText && targetEl) {
                const block = targetEl.closest('p, li, div') || targetEl;
                const rawBlock = block.innerText ? block.innerText.trim().replace(/\s+/g, ' ') : '';
                if (rawBlock) {
                    const sentences = rawBlock.split(/(?<=[.!?])\s+/);
                    const matchSent = sentences.find(s => s.toLowerCase().includes(selectedTerm.toLowerCase()));
                    contextText = matchSent || rawBlock.slice(0, 250);
                }
            }

            return {
                term: selectedTerm,
                context: contextText || selectedTerm,
                explanation: explanationText,
            };
        };

        // Bắt sự kiện mouseup ở CAPTURE PHASE (chạy TRƯỚC khi TextHighlighter của Study4 xóa vùng chọn!)
        const onSelectionMouseUp = (e) => {
            if (e.target.closest?.('#s4-anki-modal-backdrop, #s4-reading-bar, #s4-anki-SelectionBtn')) return;

            const sel = window.getSelection();
            let text = sel ? sel.toString().trim() : '';
            let targetEl = e.target;

            // Dự phòng 1: Lấy từ cache của selectionchange nếu Study4 vừa xóa vùng bôi đen
            if (!text && Date.now() - cachedSelection.time < 400) {
                text = cachedSelection.text;
                if (cachedSelection.anchorEl) targetEl = cachedSelection.anchorEl;
            }

            // Dự phòng 2: Nếu click vào cụm từ đã được Study4 highlight vàng (.highlighted[data-timestamp])
            if (!text) {
                const hlSpan = e.target.closest?.('.highlighted[data-highlighted="true"]');
                if (hlSpan) {
                    const ts = hlSpan.getAttribute('data-timestamp');
                    if (ts && hlSpan.parentElement) {
                        const allChunks = hlSpan.closest('.highlighter-context, body').querySelectorAll(`.highlighted[data-timestamp="${ts}"]`);
                        text = Array.from(allChunks).map(el => el.textContent).join('').trim();
                    } else {
                        text = hlSpan.textContent.trim();
                    }
                }
            }

            if (text.length >= 2 && text.length <= 200) {
                currentSelectionInfo = extractContextFromElement(targetEl, text);
                selBtn.style.left = `${Math.min(window.innerWidth - 135, Math.max(10, e.clientX + 8))}px`;
                selBtn.style.top = `${Math.max(10, e.clientY - 38)}px`;
                selBtn.style.display = 'block';
                // Reset cache để click ra ngoài lần sau sẽ ẩn nút
                cachedSelection = { text: '', anchorEl: null, time: 0 };
            } else {
                selBtn.style.display = 'none';
            }
        };

        document.addEventListener('mouseup', onSelectionMouseUp, true);
        window.__s4RemoveSelectionListener = () => {
            document.removeEventListener('mouseup', onSelectionMouseUp, true);
            document.removeEventListener('selectionchange', onSelectionChange);
        };

        selBtn.addEventListener('click', () => {
            if (!currentSelectionInfo) return;
            selBtn.style.display = 'none';
            document.getElementById('s4-anki-front').value = currentSelectionInfo.term;
            document.getElementById('s4-anki-context').value = currentSelectionInfo.context;
            document.getElementById('s4-anki-back').value = currentSelectionInfo.explanation;
            document.getElementById('s4-anki-status').textContent = '';
            backdrop.classList.add('is-open');
            document.getElementById('s4-anki-back').focus();
        });

        backdrop.addEventListener('click', async (e) => {
            const btn = e.target.closest('[data-anki-act]');
            if (e.target === backdrop || btn?.getAttribute('data-anki-act') === 'close') {
                backdrop.classList.remove('is-open');
                return;
            }
            if (!btn) return;
            const act = btn.getAttribute('data-anki-act');
            const deck = document.getElementById('s4-anki-deck').value.trim() || 'Default';
            const model = document.getElementById('s4-anki-model').value.trim() || 'Basic';
            const front = document.getElementById('s4-anki-front').value.trim();
            const context = document.getElementById('s4-anki-context').value.trim();
            const back = document.getElementById('s4-anki-back').value.trim();
            const statusEl = document.getElementById('s4-anki-status');

            localStorage.setItem('s4_anki_deck', deck);
            localStorage.setItem('s4_anki_model', model);

            const escFront = escapeHtml(front);
            const highlightedContext = escapeHtml(context).replace(
                new RegExp(`(${escFront.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'),
                '<b>$1</b>'
            );
            const fullFront = `<div style="font-size:18px;font-weight:bold;color:#1d4ed8;margin-bottom:8px;">${escFront}</div><div style="font-size:14px;color:#334155;">${highlightedContext}</div>`;
            const fullBack = escapeHtml(back).replace(/\n/g, '<br>');

            if (act === 'copy') {
                await navigator.clipboard.writeText(`${front} — ${context}\t${back.replace(/\s+/g, ' ')}`);
                statusEl.innerHTML = `<span style="color:#15803d;font-weight:600;">✅ Đã copy vào Clipboard (định dạng TSV nạp nhanh vào Anki/Quizlet)!</span>`;
            } else if (act === 'save') {
                try {
                    statusEl.innerHTML = `<span style="color:#2563eb;">⏳ Đang kết nối AnkiConnect (127.0.0.1:8765)...</span>`;
                    const fieldsMap = await ankiInvoke('modelFieldNames', { modelName: model });
                    const f1 = fieldsMap?.[0] || 'Front';
                    const f2 = fieldsMap?.[1] || 'Back';
                    await ankiInvoke('createDeck', { deck });
                    await ankiInvoke('addNote', {
                        note: {
                            deckName: deck,
                            modelName: model,
                            fields: { [f1]: fullFront, [f2]: fullBack },
                            tags: ['study4', 'toeic-reading'],
                        },
                    });
                    statusEl.innerHTML = `<span style="color:#15803d;font-weight:600;">🎉 Đã thêm thẻ "${escFront}" vào bộ thẻ "${escapeHtml(deck)}" thành công!</span>`;
                    setTimeout(() => backdrop.classList.remove('is-open'), 900);
                    syncAnkiWeb(); // Chạy nền, lỗi đồng bộ không ảnh hưởng thẻ đã lưu
                } catch (err) {
                    statusEl.innerHTML = `<span style="color:#b91c1c;">⚠️ Không kết nối được AnkiConnect (${escapeHtml(err.message)}). Hãy bật phần mềm Anki + cài addon AnkiConnect (2055492159) và thêm <code>https://study4.com</code> vào <code>webCorsOriginList</code>, hoặc bấm nút <b>Copy Flashcard</b> bên cạnh nhé!</span>`;
                }
            }
        });
    };

    // ==================== 5. SỔ LỖI, TAG DẠNG CÂU & DASHBOARD ====================
    // Toàn bộ dữ liệu lưu ở localStorage (key s4_toeic_store_v1), có xuất/nhập JSON để backup.
    const STORE_KEY = 's4_toeic_store_v1';
    const GOAL_PCT = 90;
    const TAGS = [
        { id: 'pos', label: 'Từ loại' },
        { id: 'tense', label: 'Thì / Động từ' },
        { id: 'prep', label: 'Giới từ' },
        { id: 'conj', label: 'Liên từ' },
        { id: 'pron', label: 'Đại từ' },
        { id: 'comp', label: 'So sánh' },
        { id: 'rel', label: 'Mệnh đề quan hệ' },
        { id: 'vocab', label: 'Từ vựng' },
        { id: 'other', label: 'Khác' },
    ];
    const TAG_LABEL = Object.fromEntries(TAGS.map(t => [t.id, t.label]));
    const testId = (location.pathname.match(/\/tests\/(\d+)/) || [])[1] || 'unknown';
    const resultId = (location.pathname.match(/\/results\/(\d+)/) || [])[1] || null;
    const isReviewPage = !!resultId || !!document.querySelector('.question-number.correct, .question-number.wrong');
    const timesKey = `s4_times_${testId}`;
    const dashState = { tab: 'overview', part: '56', tag: 'all' };

    styleEl.textContent += `
        .s4-tagrow { margin-top: 8px; font-size: 12px; display: flex; align-items: center; gap: 6px; color: #475569; }
        .s4-tag-select, .s4-log-tag, .s4-flt { padding: 3px 6px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 12px; background: #fff; color: #0f172a; }
        .s4-toast { position: fixed; bottom: 80px; left: 50%; transform: translateX(-50%); background: #0f172a; color: #fff; padding: 7px 14px; border-radius: 8px; z-index: 100000; font-size: 12.5px; box-shadow: 0 6px 18px rgba(0,0,0,.3); }
        #s4-dash-backdrop { position: fixed; inset: 0; background: rgba(15,23,42,.55); z-index: 99999; display: none; align-items: center; justify-content: center; padding: 16px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
        #s4-dash-backdrop.is-open { display: flex; }
        .s4-dash { background: #fff; color: #0f172a; width: 100%; max-width: 800px; max-height: 88vh; overflow: auto; border-radius: 12px; padding: 16px 18px; box-shadow: 0 20px 40px rgba(0,0,0,.3); font-size: 13px; }
        .s4-dash .s4-rb-btn { background: #f1f5f9; color: #334155; border-color: #cbd5e1; }
        .s4-dash .s4-rb-btn.is-active { background: #2563eb; color: #fff; border-color: #1d4ed8; }
        .s4-dash-tabs { display: flex; gap: 6px; flex-wrap: wrap; margin: 10px 0 12px; }
        .s4-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 14px; }
        .s4-card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; }
        .s4-big { font-size: 26px; font-weight: 700; }
        .s4-muted { color: #64748b; font-size: 12px; }
        .s4-bar-track { position: relative; background: #e2e8f0; border-radius: 4px; height: 10px; margin: 6px 0; }
        .s4-bar-fill { height: 100%; border-radius: 4px; background: #2563eb; }
        .s4-bar-goal { position: absolute; top: -3px; bottom: -3px; width: 2px; background: #dc2626; left: ${GOAL_PCT}%; }
        .s4-trow { display: grid; grid-template-columns: 130px 1fr 130px; gap: 8px; align-items: center; margin: 5px 0; }
        .s4-log-item { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; margin-bottom: 8px; }
        .s4-log-head { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 4px; }
        .s4-log-text { color: #334155; margin-bottom: 4px; }
        .s4-log-opt { font-size: 12px; color: #475569; }
        .s4-log-opt.is-answer { color: #15803d; font-weight: 700; }
    `;

    const showToast = (msg, ms = 2200) => {
        document.querySelector('.s4-toast')?.remove();
        const t = document.createElement('div');
        t.className = 's4-toast';
        t.textContent = msg;
        document.body.appendChild(t);
        setTimeout(() => t.remove(), ms);
    };

    const emptyStore = () => ({ v: 1, records: {}, attempts: {} });
    const loadStore = () => {
        try {
            const s = JSON.parse(localStorage.getItem(STORE_KEY));
            if (s && s.records && s.attempts) return s;
        } catch (e) {}
        return emptyStore();
    };
    const saveStore = (s) => {
        try {
            localStorage.setItem(STORE_KEY, JSON.stringify(s));
            return true;
        } catch (e) {
            showToast('⚠️ Không lưu được dữ liệu (localStorage đầy hoặc bị chặn)');
            return false;
        }
    };
    const loadTimes = () => {
        try { return JSON.parse(localStorage.getItem(timesKey)) || {}; } catch (e) { return {}; }
    };
    const saveTimes = (t) => {
        try { localStorage.setItem(timesKey, JSON.stringify(t)); } catch (e) {}
    };

    // Ghi lại thời gian làm từng câu (khi đang làm bài, không phải trang xem đáp án)
    const parseQNum = (qEl) => parseInt(getQuestionNumberText(qEl).replace(/\D/g, ''), 10) || 0;
    const flushTime = () => {
        if (isReviewPage || !activeQuestion) return;
        const delta = elapsedDeciSec - flushedDeci;
        if (delta < 10) return; // dưới 1 giây thì bỏ qua
        const num = parseQNum(activeQuestion);
        if (!num) return;
        const times = loadTimes();
        times[num] = Math.round(((times[num] || 0) + delta / 10) * 10) / 10;
        saveTimes(times);
        flushedDeci = elapsedDeciSec;
    };

    // Xác định Part: ưu tiên gợi ý trong DOM/URL, sau đó mới suy từ số câu (101-130 = P5, 131-146 = P6, 147-200 = P7)
    const getPart = (qEl, num) => {
        const hint = qEl.closest('[id*="part" i], [class*="part" i]');
        const m = (hint && `${hint.id} ${hint.className}`.match(/part[-_ ]?([1-7])\b/i))
            || location.search.match(/[?&]part=([1-7])\b/i);
        if (m) return parseInt(m[1], 10);
        if (num >= 101 && num <= 130) return 5;
        if (num >= 131 && num <= 146) return 6;
        if (num >= 147 && num <= 200) return 7;
        if (num >= 71 && num <= 100) return 4;
        if (num >= 32 && num <= 70) return 3;
        if (num >= 7 && num <= 31) return 2;
        if (num >= 1 && num <= 6) return 1;
        return 0;
    };

    const getStatus = (q) => {
        const badge = q.querySelector('.question-number');
        if (badge?.classList.contains('correct') || q.querySelector('input[type="radio"].correct:checked')) return 'correct';
        if (badge?.classList.contains('wrong')) return 'wrong';
        return 'blank';
    };

    const extractAnswer = (q) => {
        const checks = Array.from(q.querySelectorAll('.form-check'));
        const idx = checks.findIndex(c => c.querySelector('input[type="radio"].correct'));
        if (idx >= 0) return 'ABCD'[idx] || '';
        const m = q.innerText.match(/Đáp án đúng\s*:\s*([A-D])/i);
        return m ? m[1].toUpperCase() : '';
    };

    const buildRecord = (q, store, times) => {
        const num = parseQNum(q);
        const part = num ? getPart(q, num) : 0;
        if (!num || !part) return null;
        const key = `${testId}:${num}`;
        const old = store.records[key] || {};
        const status = getStatus(q);
        const checks = Array.from(q.querySelectorAll('.form-check'));
        return {
            key, testId, num, part,
            ok: status === 'correct',
            blank: status === 'blank',
            sec: times[num] !== undefined ? times[num] : (old.sec ?? null),
            tag: old.tag || null,
            text: (q.querySelector('.question-text')?.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 300),
            options: checks.map(c => c.innerText.trim().replace(/\s+/g, ' ').slice(0, 120)),
            answer: extractAnswer(q),
            url: location.pathname,
            ts: Date.now(),
        };
    };

    // Lưu kết quả của trang Xem đáp án vào Sổ lỗi + thống kê theo lần làm
    const saveResults = () => {
        const store = loadStore();
        const times = loadTimes();
        const parts = {};
        let n = 0;
        document.querySelectorAll('.question-wrapper').forEach(q => {
            const rec = buildRecord(q, store, times);
            if (!rec) return;
            store.records[rec.key] = rec;
            n++;
            const p = (parts[rec.part] = parts[rec.part] || { t: 0, c: 0, secSum: 0, secN: 0 });
            p.t++;
            if (rec.ok) p.c++;
            if (rec.sec != null) { p.secSum += rec.sec; p.secN++; }
        });
        if (!n) return 0;
        const attemptId = resultId ? `${testId}:${resultId}` : `${testId}:d${new Date().toISOString().slice(0, 10)}`;
        store.attempts[attemptId] = { ts: store.attempts[attemptId]?.ts || Date.now(), testId, parts };
        saveStore(store);
        try { localStorage.removeItem(timesKey); } catch (e) {}
        return n;
    };

    const setTag = (q, tagId) => {
        const store = loadStore();
        const rec = buildRecord(q, store, loadTimes());
        if (!rec) return false;
        rec.tag = tagId || null;
        store.records[rec.key] = rec;
        saveStore(store);
        const sel = q.querySelector('.s4-tag-select');
        if (sel) sel.value = tagId || '';
        return true;
    };

    const injectTagRows = () => {
        if (!isReviewPage) return;
        const store = loadStore();
        document.querySelectorAll('.question-wrapper').forEach(q => {
            if (q.querySelector('.s4-tagrow')) return;
            const cur = store.records[`${testId}:${parseQNum(q)}`]?.tag || '';
            const row = document.createElement('div');
            row.className = 's4-tagrow';
            row.innerHTML = `<span>🏷️ Dạng câu:</span><select class="s4-tag-select"><option value="">— chưa gắn (Shift+1…9) —</option>${
                TAGS.map((t, i) => `<option value="${t.id}"${t.id === cur ? ' selected' : ''}>${i + 1}. ${t.label}</option>`).join('')
            }</select>`;
            (q.querySelector('.question-content') || q).appendChild(row);
        });
    };

    const onDocChange = (e) => {
        if (!e.target.classList?.contains('s4-tag-select')) return;
        const q = e.target.closest('.question-wrapper');
        if (q && setTag(q, e.target.value)) {
            showToast(`🏷️ Câu ${getQuestionNumberText(q)}: ${TAG_LABEL[e.target.value] || 'bỏ tag'}`);
        }
    };

    // ---------- Dashboard ----------
    const pct = (c, t) => (t ? Math.round((c * 100) / t) : 0);
    const pctBar = (p) => `<div class="s4-bar-track"><div class="s4-bar-fill" style="width:${p}%;background:${p >= GOAL_PCT ? '#16a34a' : '#2563eb'}"></div><div class="s4-bar-goal"></div></div>`;

    const renderOverview = (store) => {
        const attempts = Object.values(store.attempts).sort((a, b) => a.ts - b.ts);
        const partCard = (p) => {
            const list = attempts.filter(a => a.parts[p]?.t > 0);
            if (!list.length) return `<div class="s4-card"><b>Part ${p}</b><div class="s4-muted">Chưa có dữ liệu. Mở trang Xem đáp án của một bài đã làm.</div></div>`;
            const last = list[list.length - 1].parts[p];
            const recent = list.slice(-5);
            const avg = Math.round(recent.reduce((s, a) => s + pct(a.parts[p].c, a.parts[p].t), 0) / recent.length);
            const secSum = recent.reduce((s, a) => s + a.parts[p].secSum, 0);
            const secN = recent.reduce((s, a) => s + a.parts[p].secN, 0);
            const lastPct = pct(last.c, last.t);
            return `<div class="s4-card"><b>Part ${p}</b>
                <div class="s4-big" style="color:${lastPct >= GOAL_PCT ? '#16a34a' : '#0f172a'}">${lastPct}%</div>
                ${pctBar(lastPct)}
                <div class="s4-muted">Lần gần nhất: ${last.c}/${last.t} · TB ${recent.length} lần: ${avg}% · ${secN ? (secSum / secN).toFixed(1) + 's/câu' : 'chưa có dữ liệu thời gian'}</div></div>`;
        };

        const pts = attempts.map(a => {
            const c = (a.parts[5]?.c || 0) + (a.parts[6]?.c || 0);
            const t = (a.parts[5]?.t || 0) + (a.parts[6]?.t || 0);
            return t ? { p: pct(c, t), ts: a.ts } : null;
        }).filter(Boolean).slice(-20);
        let trend = '<div class="s4-muted">Cần ít nhất 2 lần làm Part 5–6 để vẽ biểu đồ.</div>';
        if (pts.length >= 2) {
            const W = 640, H = 150, L = 34, R = 10, T = 10, B = 24;
            const x = i => L + (i * (W - L - R)) / (pts.length - 1);
            const y = v => T + (H - T - B) * (1 - v / 100);
            const d = pts.map((q, i) => `${x(i).toFixed(1)},${y(q.p).toFixed(1)}`).join(' ');
            const fmt = ts => new Date(ts).toLocaleDateString('vi-VN');
            trend = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto">
                <line x1="${L}" x2="${W - R}" y1="${y(GOAL_PCT)}" y2="${y(GOAL_PCT)}" stroke="#dc2626" stroke-dasharray="4 4"/>
                <text x="2" y="${y(GOAL_PCT) + 4}" font-size="10" fill="#dc2626">${GOAL_PCT}%</text>
                <text x="2" y="${y(0) + 4}" font-size="10" fill="#64748b">0%</text>
                <polyline points="${d}" fill="none" stroke="#2563eb" stroke-width="2"/>
                ${pts.map((q, i) => `<circle cx="${x(i)}" cy="${y(q.p)}" r="3.5" fill="#2563eb"><title>${fmt(q.ts)}: ${q.p}%</title></circle>`).join('')}
                <text x="${L}" y="${H - 6}" font-size="10" fill="#64748b">${fmt(pts[0].ts)}</text>
                <text x="${W - R}" y="${H - 6}" font-size="10" fill="#64748b" text-anchor="end">${fmt(pts[pts.length - 1].ts)}</text>
            </svg>`;
        }

        const recs = Object.values(store.records).filter(r => r.part === 5 || r.part === 6);
        const byTag = {};
        recs.forEach(r => {
            const k = r.tag || '_none';
            const o = (byTag[k] = byTag[k] || { wrong: 0, total: 0 });
            o.total++;
            if (!r.ok) o.wrong++;
        });
        const rows = Object.entries(byTag).sort((a, b) => b[1].wrong - a[1].wrong);
        const maxWrong = Math.max(1, ...rows.map(r => r[1].wrong));
        const weak = rows.length ? rows.map(([k, o]) => `<div class="s4-trow">
                <span>${k === '_none' ? '❔ Chưa gắn tag' : TAG_LABEL[k] || k}</span>
                <div class="s4-bar-track"><div class="s4-bar-fill" style="width:${(o.wrong * 100) / maxWrong}%;background:#dc2626"></div></div>
                <span class="s4-muted">${o.wrong} sai / ${o.total} câu (${pct(o.total - o.wrong, o.total)}% đúng)</span></div>`).join('')
            : '<div class="s4-muted">Chưa có câu Part 5–6 nào trong Sổ lỗi.</div>';

        return `<div class="s4-cards">${partCard(5)}${partCard(6)}</div>
            <b>📈 Độ chính xác Part 5+6 theo từng lần làm</b>${trend}
            <div style="margin-top:14px"><b>🎯 Dạng câu bạn sai nhiều nhất (Part 5–6)</b></div>${weak}
            <div class="s4-muted" style="margin-top:6px">Tip: ở trang Xem đáp án, bấm Shift+1…9 để gắn dạng câu cho câu đang chọn; tag càng nhiều thống kê càng chuẩn.</div>`;
    };

    const renderLog = (store) => {
        const partOK = r => dashState.part === 'all' || (dashState.part === '56' ? (r.part === 5 || r.part === 6) : String(r.part) === dashState.part);
        const tagOK = r => dashState.tag === 'all' || (dashState.tag === 'none' ? !r.tag : r.tag === dashState.tag);
        const list = Object.values(store.records).filter(r => !r.ok && partOK(r) && tagOK(r)).sort((a, b) => b.ts - a.ts || a.num - b.num);
        const sel = (name, val, opts) => `<select class="s4-flt" data-flt="${name}">${opts.map(([v, l]) => `<option value="${v}"${v === val ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
        const filters = `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
            ${sel('part', dashState.part, [['56', 'Part 5 + 6'], ['5', 'Part 5'], ['6', 'Part 6'], ['7', 'Part 7'], ['all', 'Tất cả Part']])}
            ${sel('tag', dashState.tag, [['all', 'Mọi dạng câu'], ['none', 'Chưa gắn tag'], ...TAGS.map(t => [t.id, t.label])])}
            <span class="s4-muted" style="align-self:center">${list.length} câu sai/bỏ trống</span></div>`;
        const items = list.slice(0, 80).map(r => {
            const ai = 'ABCD'.indexOf(r.answer);
            return `<div class="s4-log-item">
                <div class="s4-log-head"><b>Câu ${r.num}</b><span class="s4-muted">Part ${r.part}${r.blank ? ' · bỏ trống' : ''}${r.sec != null ? ' · ' + r.sec + 's' : ''} · đáp án: ${escapeHtml(r.answer || '?')}</span>
                <select class="s4-log-tag" data-key="${escapeHtml(r.key)}"><option value="">— tag —</option>${TAGS.map(t => `<option value="${t.id}"${t.id === r.tag ? ' selected' : ''}>${t.label}</option>`).join('')}</select></div>
                <div class="s4-log-text">${escapeHtml(r.text || '(không lấy được nội dung câu)')}</div>
                ${(r.options || []).map((o, i) => `<div class="s4-log-opt${i === ai ? ' is-answer' : ''}">${escapeHtml(o)}</div>`).join('')}</div>`;
        }).join('');
        return filters + (items || '<div class="s4-muted">Không có câu nào khớp bộ lọc.</div>') + (list.length > 80 ? `<div class="s4-muted">Chỉ hiển thị 80 câu mới nhất.</div>` : '');
    };

    const renderData = (store) => `<div class="s4-card">
            <div>Đang lưu <b>${Object.keys(store.records).length}</b> câu và <b>${Object.keys(store.attempts).length}</b> lần làm bài trong trình duyệt này.</div>
            <div class="s4-muted" style="margin:6px 0 10px">Dữ liệu chỉ nằm trong localStorage: xóa dữ liệu trình duyệt là mất. Hãy xuất file backup định kỳ.</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button type="button" class="s4-rb-btn" data-dash-act="export">⬇️ Xuất JSON</button>
                <button type="button" class="s4-rb-btn" data-dash-act="import">⬆️ Nhập JSON (gộp)</button>
                <button type="button" class="s4-rb-btn" data-dash-act="clear" style="color:#b91c1c">🗑️ Xóa toàn bộ</button>
                <input type="file" accept="application/json" id="s4-dash-file" style="display:none">
            </div></div>`;

    const renderDashboard = () => {
        const store = loadStore();
        const body = document.getElementById('s4-dash-body');
        if (!body) return;
        document.querySelectorAll('[data-dash-tab]').forEach(b => b.classList.toggle('is-active', b.dataset.dashTab === dashState.tab));
        body.innerHTML = dashState.tab === 'overview' ? renderOverview(store) : dashState.tab === 'log' ? renderLog(store) : renderData(store);
    };

    const openDashboard = () => {
        renderDashboard();
        document.getElementById('s4-dash-backdrop')?.classList.add('is-open');
    };

    const createDashboard = () => {
        const bd = document.createElement('div');
        bd.id = 's4-dash-backdrop';
        bd.innerHTML = `<div class="s4-dash">
            <div style="display:flex;justify-content:space-between;align-items:center">
                <h3 style="margin:0;font-size:16px;">📊 Sổ lỗi & Thống kê TOEIC (mục tiêu Part 5–6 ≥ ${GOAL_PCT}%)</h3>
                <button type="button" class="s4-rb-btn" data-dash-act="close">✖</button>
            </div>
            <div class="s4-dash-tabs">
                <button type="button" class="s4-rb-btn" data-dash-tab="overview">📈 Tổng quan</button>
                <button type="button" class="s4-rb-btn" data-dash-tab="log">📝 Sổ lỗi</button>
                <button type="button" class="s4-rb-btn" data-dash-tab="data">💾 Dữ liệu</button>
            </div>
            <div id="s4-dash-body"></div></div>`;
        document.body.appendChild(bd);

        bd.addEventListener('click', (e) => {
            if (e.target === bd) { bd.classList.remove('is-open'); return; }
            const tab = e.target.closest('[data-dash-tab]');
            if (tab) { dashState.tab = tab.dataset.dashTab; renderDashboard(); return; }
            const act = e.target.closest('[data-dash-act]')?.dataset.dashAct;
            if (act === 'close') bd.classList.remove('is-open');
            else if (act === 'export') {
                const blob = new Blob([JSON.stringify(loadStore(), null, 2)], { type: 'application/json' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `s4-toeic-data-${new Date().toISOString().slice(0, 10)}.json`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            } else if (act === 'import') {
                document.getElementById('s4-dash-file')?.click();
            } else if (act === 'clear') {
                if (confirm('Xóa toàn bộ Sổ lỗi và thống kê? Hành động này không thể hoàn tác (hãy xuất JSON trước).')) {
                    try { localStorage.removeItem(STORE_KEY); } catch (err) {}
                    renderDashboard();
                }
            }
        });

        bd.addEventListener('change', (e) => {
            const t = e.target;
            if (t.dataset?.flt) {
                dashState[t.dataset.flt] = t.value;
                renderDashboard();
            } else if (t.classList.contains('s4-log-tag')) {
                const store = loadStore();
                if (store.records[t.dataset.key]) {
                    store.records[t.dataset.key].tag = t.value || null;
                    saveStore(store);
                }
            } else if (t.id === 's4-dash-file' && t.files?.[0]) {
                const reader = new FileReader();
                reader.onload = () => {
                    try {
                        const inc = JSON.parse(reader.result);
                        if (!inc || typeof inc.records !== 'object' || typeof inc.attempts !== 'object') throw new Error('Sai định dạng');
                        const store = loadStore();
                        Object.entries(inc.records).forEach(([k, r]) => {
                            if (!store.records[k] || (r.ts || 0) >= (store.records[k].ts || 0)) store.records[k] = r;
                        });
                        Object.entries(inc.attempts).forEach(([k, a]) => { store.attempts[k] = a; });
                        saveStore(store);
                        showToast('✅ Đã nhập và gộp dữ liệu');
                        renderDashboard();
                    } catch (err) {
                        showToast('⚠️ File JSON không hợp lệ: ' + err.message);
                    }
                };
                reader.readAsText(t.files[0]);
            }
        });
    };

    // ==================== 6. THANH CÔNG CỤ CHÍNH & PHÍM TẮT ====================
    const bar = document.createElement('div');
    bar.id = 's4-reading-bar';
    bar.innerHTML = `
        <span class="s4-rb-btn" data-rb-act="minimize" title="Thu gọn / Mở rộng thanh Reading Helper" style="font-weight:700;">
            📖 Reading Helper
        </span>
        <div class="s4-rb-content">
            <span id="s4-rb-timer" class="s4-timer-badge" title="Click để Reset đồng hồ câu hiện tại (Xanh <20s, Cam 20-30s, Đỏ >30s)">
                ⏱️ Câu ?: 0.0s
            </span>

            <button type="button" class="s4-rb-btn" data-rb-act="prev" title="Câu trước (Phím K)">⬆ Câu trước</button>
            <button type="button" class="s4-rb-btn" data-rb-act="next" title="Câu tiếp theo (Phím J)">⬇ Câu kế</button>

            <span class="s4-rb-sep"></span>

            <button type="button" class="s4-rb-btn" data-rb-act="blind-retry" title="Ẩn đáp án đúng & lời giải trên trang Đáp án để tự chọn lại A/B/C/D">
                🙈 Che đáp án (Làm lại)
            </button>

            <select class="s4-rb-select" data-rb-act="filter" title="Lọc danh sách câu hỏi trên trang Giải chi tiết">
                <option value="all">📋 Hiện tất cả câu</option>
                <option value="wrong">❌ Chỉ hiện câu Sai / Bỏ trống</option>
                <option value="correct">✅ Chỉ hiện câu Đúng</option>
            </select>
            <span id="s4-rb-count" style="font-size:11.5px;color:#94a3b8;"></span>

            <span class="s4-rb-sep"></span>

            <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;font-size:12px;" title="Khi bấm phím tắt 1/2/3/4 hoặc A/B/C/D sẽ tự nhảy sang câu kế tiếp">
                <input type="checkbox" id="s4-rb-autonext" checked>
                Phím A/B/C/D tự qua câu
            </label>

            <span class="s4-rb-sep"></span>

            <button type="button" class="s4-rb-btn" data-rb-act="dashboard" title="Sổ lỗi, thống kê Part 5–6, backup dữ liệu">📊 Sổ lỗi</button>
            ${isReviewPage ? '<button type="button" class="s4-rb-btn" data-rb-act="save-results" title="Lưu lại kết quả trang này vào Sổ lỗi (tự động lưu khi mở trang)">💾 Lưu kết quả</button>' : ''}
        </div>
    `;
    document.body.appendChild(bar);

    bar.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-rb-act]');
        if (e.target.id === 's4-rb-timer') {
            flushTime();
            elapsedDeciSec = 0;
            flushedDeci = 0;
            updateTimerUI();
            return;
        }
        if (!btn) return;
        const act = btn.getAttribute('data-rb-act');
        if (act === 'minimize') {
            bar.classList.toggle('is-minimized');
        } else if (act === 'prev') {
            moveQuestion(-1);
        } else if (act === 'next') {
            moveQuestion(1);
        } else if (act === 'dashboard') {
            openDashboard();
        } else if (act === 'save-results') {
            const n = saveResults();
            injectTagRows();
            showToast(n ? `💾 Đã lưu ${n} câu vào Sổ lỗi` : '⚠️ Không tìm thấy câu hỏi nào để lưu');
        } else if (act === 'blind-retry') {
            CONFIG.blindRetry = !CONFIG.blindRetry;
            document.body.classList.toggle('s4-blind-retry', CONFIG.blindRetry);
            btn.classList.toggle('is-active', CONFIG.blindRetry);
            if (CONFIG.blindRetry) {
                document.querySelectorAll('.question-wrapper.s4-revealed').forEach(el => el.classList.remove('s4-revealed'));
                document.querySelectorAll('.s4-retry-feedback').forEach(el => el.remove());
            }
        }
    });

    const filterSelect = bar.querySelector('[data-rb-act="filter"]');
    filterSelect.addEventListener('change', () => {
        CONFIG.filterMode = filterSelect.value;
        applyQuestionFilter();
        const first = getVisibleQuestions()[0];
        if (first) setActiveQuestion(first, true);
    });

    const autoNextCheckbox = document.getElementById('s4-rb-autonext');
    autoNextCheckbox.addEventListener('change', () => {
        CONFIG.autoNextOnKey = autoNextCheckbox.checked;
    });

    // Click vào câu hỏi bất kỳ trên trang -> đặt làm Active Question & xử lý Blind Retry nếu click vào đáp án
    const onDocClick = (e) => {
        const qEl = e.target.closest?.('.question-wrapper');
        if (!qEl) return;
        setActiveQuestion(qEl, false);

        if (CONFIG.blindRetry && !qEl.classList.contains('s4-revealed')) {
            const formCheck = e.target.closest?.('.form-check');
            if (formCheck && qEl.contains(formCheck)) {
                e.preventDefault();
                e.stopPropagation();
                const radio = formCheck.querySelector('input[type="radio"]');
                handleBlindRetryAttempt(qEl, formCheck, radio);
            }
        }
    };

    // Phím tắt bàn phím cho Speed Drill Part 5 (A/B/C/D hoặc 1/2/3/4, J/K chuyển câu)
    const onDocKeyDown = (e) => {
        const tag = e.target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) {
            if (e.ctrlKey && e.key === 'Enter' && document.getElementById('s4-anki-modal-backdrop')?.classList.contains('is-open')) {
                e.preventDefault();
                document.querySelector('[data-anki-act="save"]')?.click();
            }
            return;
        }
        if (e.ctrlKey || e.altKey || e.metaKey) return;

        // Shift + 1…9: gắn dạng câu cho câu đang chọn (trang Xem đáp án)
        if (e.shiftKey && isReviewPage && /^Digit[1-9]$/.test(e.code)) {
            const tag = TAGS[parseInt(e.code.slice(5), 10) - 1];
            if (tag && activeQuestion) {
                e.preventDefault();
                if (setTag(activeQuestion, tag.id)) showToast(`🏷️ Câu ${getQuestionNumberText(activeQuestion)}: ${tag.label}`);
            }
            return;
        }

        const key = e.key.toUpperCase();
        if (key === '1' || key === 'A') {
            e.preventDefault();
            selectOptionOnActiveQuestion(0);
        } else if (key === '2' || key === 'B') {
            e.preventDefault();
            selectOptionOnActiveQuestion(1);
        } else if (key === '3' || key === 'C') {
            e.preventDefault();
            selectOptionOnActiveQuestion(2);
        } else if (key === '4' || key === 'D') {
            e.preventDefault();
            selectOptionOnActiveQuestion(3);
        } else if (key === 'J') {
            e.preventDefault();
            moveQuestion(1);
        } else if (key === 'K') {
            e.preventDefault();
            moveQuestion(-1);
        }
    };

    document.addEventListener('click', onDocClick, true);
    window.addEventListener('keydown', onDocKeyDown);
    createAnkiModalAndButton();
    createDashboard();
    document.addEventListener('change', onDocChange);
    const onHide = () => { if (document.hidden) flushTime(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flushTime);
    if (isReviewPage) {
        // Tự lưu kết quả vào Sổ lỗi khi mở trang Xem đáp án
        setTimeout(() => {
            const n = saveResults();
            injectTagRows();
            if (n) showToast(`💾 Đã lưu ${n} câu vào Sổ lỗi`);
        }, 800);
    }

    // Khởi động bộ đếm nhịp 0.1s nhẹ nhàng
    timerInterval = setInterval(() => {
        if (CONFIG.timerRunning && activeQuestion && !document.hidden) {
            elapsedDeciSec++;
            updateTimerUI();
        }
    }, 100);

    // Chọn câu đầu tiên và cập nhật số lượng
    const firstQ = getVisibleQuestions()[0];
    if (firstQ) setActiveQuestion(firstQ, false);
    applyQuestionFilter();

    window.__s4ReadingHelperCleanup = () => {
        clearInterval(timerInterval);
        document.removeEventListener('click', onDocClick, true);
        window.removeEventListener('keydown', onDocKeyDown);
        if (window.__s4RemoveSelectionListener) window.__s4RemoveSelectionListener();
        flushTime();
        document.removeEventListener('change', onDocChange);
        document.removeEventListener('visibilitychange', onHide);
        window.removeEventListener('pagehide', flushTime);
        document.getElementById('s4-dash-backdrop')?.remove();
        document.querySelectorAll('.s4-tagrow, .s4-toast').forEach(el => el.remove());
        bar.remove();
        styleEl.remove();
        document.getElementById('s4-anki-SelectionBtn')?.remove();
        document.getElementById('s4-anki-modal-backdrop')?.remove();
    };

    console.log('✅ [Study4 Reading & Part 5 Helper v1.2.0] Đã kích hoạt! Dùng phím A/B/C/D (hoặc 1/2/3/4) để chọn đáp án nhanh, J/K để chuyển câu.');
})();
