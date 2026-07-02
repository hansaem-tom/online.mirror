// @ts-strict-ignore
/* -*- js-indent-level: 8 -*- */
/*
 * Copyright the Collabora Online contributors.
 *
 * SPDX-License-Identifier: MPL-2.0
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
/*
 * Control.ShortcutMenu - '!'-triggered quick action popup for Impress.
 *
 * When the user types '!' while editing text in a presentation, a small
 * autocomplete-style popup opens with host-integration actions. Selecting
 * an entry removes the typed trigger text from the document and notifies
 * the WOPI host (the embedding React app) through a 'UI_ShortcutMenu'
 * postMessage, so the host can react (insert content back via
 * 'Send_UNO_Command'/'Action_...' messages, open its own panels, etc.).
 */

/* global app _ */

interface ShortcutMenuItem {
	action: string;
	label: string;
}

class ShortcutMenu extends AutoCompletePopup {
	declare map: any;
	declare newPopupData: PopupData;
	shortcuts: Array<ShortcutMenuItem>;
	filteredShortcuts: Array<ShortcutMenuItem>;
	partialShortcut: Array<string>;
	typingShortcut: boolean;
	cursorPosAtStart: Point;

	constructor(map: any) {
		super(AutoCompleteDialogId.ShortcutMenu, map);
	}

	onAdd() {
		this.newPopupData.isAutoCompletePopup = true;
		this.typingShortcut = false;
		this.partialShortcut = [];
		this.filteredShortcuts = [];
		this.cursorPosAtStart = { x: 0, y: 0 } as Point;
		// Temporary hard-coded entries; eventually the host should be able
		// to provide these through a postMessage.
		this.shortcuts = [
			{ action: 'insert-timestamp', label: _('타임스탬프 삽입 (React)') },
			{ action: 'summarize-slide', label: _('AI 슬라이드 요약 (React)') },
			{ action: 'request-image', label: _('이미지 요청 (React)') },
			{ action: 'open-panel', label: _('React 패널 열기') },
		];
	}

	getPopupEntries(): any[] {
		const entries: Array<TreeEntryJSON> = [];
		const text = this.getPartialShortcut();

		if (text.length > 0) {
			this.filteredShortcuts = this.shortcuts.filter(
				(item: ShortcutMenuItem) =>
					item.label.toLowerCase().includes(text.toLowerCase()) ||
					item.action.toLowerCase().includes(text.toLowerCase()),
			);
		} else {
			this.filteredShortcuts = this.shortcuts;
		}

		for (const i in this.filteredShortcuts) {
			entries.push({
				text: this.filteredShortcuts[i].label,
				columns: [{ text: this.filteredShortcuts[i].label }],
				row: i.toString(),
			} as TreeEntryJSON);
		}
		return entries;
	}

	openShortcutMenuPopup() {
		if (!this.typingShortcut) return;

		const entries = this.getPopupEntries();
		if (entries.length === 0) {
			this.closeShortcutMenuPopup(false);
			return;
		}

		// change start position if cursor Y position changes, e.g. when the
		// typed text wraps to the next line (same trick as Control.Mention).
		const currentPos = this.getCursorPosition();
		let cursorPos = { ...this.cursorPosAtStart };
		if (this.cursorPosAtStart.y !== currentPos.y) {
			cursorPos = currentPos;
			this.cursorPosAtStart = currentPos;
		}
		// cursor position is canvas-relative; shift by the canvas offset to
		// get viewport coordinates for the popup.
		const canvasEl = this.map._docLayer._canvas.getBoundingClientRect();
		cursorPos.x += canvasEl.left;
		cursorPos.y += canvasEl.top;

		const control = this.getTreeJSON();
		if (window.L.DomUtil.get(this.popupId + 'List')) {
			const data = this.getPopupJSON(control, cursorPos);
			(data.control as TreeWidgetJSON).entries = entries;
			this.sendUpdate(data);
			return;
		}

		if (window.L.DomUtil.get(this.popupId))
			this.closeShortcutMenuPopup(true);

		const data = this.newPopupData;
		data.children[0].children[0] = control;
		(data.children[0].children[0] as TreeWidgetJSON).entries = entries;
		data.posx = cursorPos.x;
		data.posy = cursorPos.y;
		this.sendJSON(data);

		this.map.fire('postMessage', {
			msgId: 'UI_ShortcutMenu',
			args: { type: 'opened', part: this.map._docLayer._selectedPart },
		});
	}

	closeShortcutMenuPopup(typingShortcut: boolean): void {
		this.typingShortcut = typingShortcut;
		if (!typingShortcut) this.partialShortcut = [];

		const popup =
			window.L.DomUtil.get(this.popupId) ||
			window.L.DomUtil.get(this.popupId + 'List');
		if (!popup) return;

		this.map.jsdialog.focusToLastElement(this.popupId);
		if (this.isSmallScreenDevice) this.map.fire('closemobilewizard');
		else this.map.jsdialog.clearDialog(this.popupId);
	}

	// typed text excluding the '!' trigger
	getPartialShortcut(): string {
		return this.partialShortcut.join('').substring(1);
	}

	isTypingShortcut(): boolean {
		return this.typingShortcut;
	}

	handleShortcutInput(ev: any) {
		if (!this.typingShortcut) {
			if (ev.data === '!') {
				this.partialShortcut.push(ev.data);
				this.typingShortcut = true;
				this.cursorPosAtStart = this.getCursorPosition();
				this.openShortcutMenuPopup();
			}
			return;
		}

		const deleteEvent =
			ev.inputType === 'deleteContentBackward' ||
			ev.inputType === 'deleteContentForward';
		if (deleteEvent) {
			const ch = this.partialShortcut.pop();
			if (ch === '!') this.closeShortcutMenuPopup(false);
			else this.openShortcutMenuPopup();
			return;
		}

		const regEx = /^[0-9a-zA-Z가-힣 ]+$/;
		if (ev.data && ev.data.match(regEx)) {
			this.partialShortcut.push(ev.data);
			this.openShortcutMenuPopup();
		} else {
			this.closeShortcutMenuPopup(false);
		}
	}

	callback(objectType: any, eventType: any, object: any, index: number) {
		if (eventType === 'close') {
			this.closeShortcutMenuPopup(false);
		} else if (eventType === 'select' || eventType === 'activate') {
			const item = this.filteredShortcuts[index];

			// remove the typed trigger text ('!' + filter) from the document
			const removeCount = this.partialShortcut.length;
			if (removeCount > 0)
				this.map._textInput._removeTextContent(removeCount, 0);

			this.map.fire('postMessage', {
				msgId: 'UI_ShortcutMenu',
				args: {
					type: 'selected',
					action: item ? item.action : '',
					label: item ? item.label : '',
					part: this.map._docLayer._selectedPart,
				},
			});
			this.closeShortcutMenuPopup(false);
			this.map.focus();
		} else if (eventType === 'keydown') {
			if (object.key !== 'Tab' && object.key !== 'Shift') {
				this.map.focus();
				return true;
			}
		}
		return false;
	}
}
