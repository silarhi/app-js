/*
 * This file is part of the @silarhi/app-js package.
 *
 * (c) SILARHI <dev@silarhi.fr>
 *
 * This source file is subject to the MIT license that is bundled
 * with this source code in the file LICENSE.
 */

import { warnDeprecated } from '../deprecation'
import { on } from '../dom'
import type { Listener } from '../types'

export interface AutoSubmitOptions {
    /** Default `[data-autosubmit]`. */
    selector?: string
    /** The events that submit, default `['change']`: a widget's own one (`complete.bs.otpInput`) works too. */
    submitOn?: string[]
    /** @deprecated use `submitOn` */
    event?: string
}

/**
 * Submit the form of a field once it changes: a filter, a sort select, an OTP
 * input once complete. A field rendered outside its form joins it with the
 * `form` attribute, which `field.form` follows; on a form, any change in it
 * submits it.
 *
 * `requestSubmit()` fires `submit`, so validation, `submitOnce()` and a
 * library sending forms itself (Turbo) take it as a click on the submit button.
 */
export function autoSubmit({
    selector = '[data-autosubmit]',
    submitOn,
    event,
}: AutoSubmitOptions = {}): Listener<HTMLElement> {
    if (event !== undefined) {
        warnDeprecated('autoSubmit.event', 'The "event" option of autoSubmit() is deprecated, use "submitOn" instead.')
    }
    const types = submitOn ?? (event !== undefined ? [event] : ['change'])

    return {
        selector,
        connect(element) {
            const cleanups = types.map((type) => on(element, type, () => formOf(element)?.requestSubmit()))

            return () => {
                for (const cleanup of cleanups) {
                    cleanup()
                }
            }
        },
    }
}

function formOf(element: HTMLElement): HTMLFormElement | null {
    const form = 'form' in element ? element.form : null

    return form instanceof HTMLFormElement ? form : element.closest('form')
}
