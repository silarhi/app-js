/*
 * This file is part of the @silarhi/app-js package.
 *
 * (c) SILARHI <dev@silarhi.fr>
 *
 * This source file is subject to the MIT license that is bundled
 * with this source code in the file LICENSE.
 */

import { on } from '../dom'
import type { Cleanup, Listener } from '../types'

export interface SubmitOnceOptions {
    /** Default `form[data-submit-once]`. */
    selector?: string
    /**
     * The events that start a submission, on the form (or the window). One a
     * handler cancels locks nothing. Default `['submit']`; a library that sends
     * the form itself adds its own: `['submit', 'turbo:submit-start']`.
     */
    lockOn?: string[]
    /**
     * The events that end it, on the form or the window. Default `['pageshow']`,
     * the page restored from the back/forward cache; a library that sends the
     * form itself adds its own: `['pageshow', 'turbo:submit-end']`.
     */
    releaseOn?: string[]
}

type SubmitButton = HTMLButtonElement | HTMLInputElement

/**
 * Disable the submit buttons of a form while it submits, so a second click
 * does not send it twice. The form gets `aria-busy="true"` meanwhile, for a
 * spinner to hang on.
 *
 * The buttons are disabled on the events of `lockOn` and come back on those of
 * `releaseOn`, and when the form is unmounted. A submission a handler
 * cancelled (validation, a confirm dialog) disables nothing.
 */
export function submitOnce({
    selector = 'form[data-submit-once]',
    lockOn = ['submit'],
    releaseOn = ['pageshow'],
}: SubmitOnceOptions = {}): Listener<HTMLFormElement> {
    return {
        selector,
        connect(form) {
            let locked: SubmitButton[] = []
            let timer: ReturnType<typeof setTimeout> | undefined

            const lock = () => {
                if (locked.length > 0) {
                    return
                }
                locked = submitButtons(form).filter((button) => !button.disabled)
                for (const button of locked) {
                    button.disabled = true
                }
                form.setAttribute('aria-busy', 'true')
            }

            const release = () => {
                clearTimeout(timer)
                for (const button of locked) {
                    button.disabled = false
                }
                locked = []
                form.removeAttribute('aria-busy')
            }

            // A cancelable event locks once every handler ran: the submitter is
            // still sent (the browser reads the form when `submit` ends), and a
            // cancelled submission is known.
            const onLock = (event: Event) => {
                if (!event.cancelable) {
                    lock()
                    return
                }
                timer = setTimeout(() => {
                    if (!event.defaultPrevented) {
                        lock()
                    }
                })
            }

            const cleanups = [
                ...lockOn.flatMap((type) => listen(form, type, onLock)),
                ...releaseOn.flatMap((type) => listen(form, type, release)),
            ]

            return () => {
                for (const cleanup of cleanups) {
                    cleanup()
                }
                release()
            }
        },
    }
}

/** An event on the form, or on the window (`pageshow`): not one another element bubbled up to it */
function listen(form: HTMLFormElement, type: string, handler: (event: Event) => void): Cleanup[] {
    return [
        on(form, type, handler),
        on(window, type, (event) => {
            // On the window itself: `pageshow` names the document as its target, a bubbled event its element
            if (!(event.target instanceof Element)) {
                handler(event)
            }
        }),
    ]
}

function submitButtons(form: HTMLFormElement): SubmitButton[] {
    return [...form.elements].filter(
        (element): element is SubmitButton =>
            (element instanceof HTMLButtonElement || element instanceof HTMLInputElement) &&
            (element.type === 'submit' || element.type === 'image')
    )
}
