/*
 * This file is part of the @silarhi/app-js package.
 *
 * (c) SILARHI <dev@silarhi.fr>
 *
 * This source file is subject to the MIT license that is bundled
 * with this source code in the file LICENSE.
 */

import { on } from '../dom'
import type { ConnectContext, Listener } from '../types'
import {
    type CreationOptionsJson,
    decodeCreationOptions,
    decodeRequestOptions,
    encodeCredential,
    failureOf,
    hasWebauthn,
    hideFailure,
    showFailure,
    WEBAUTHN_MESSAGES,
    type WebauthnErrorHandler,
    type WebauthnMessages,
    type WebauthnRequestOptionsJson,
} from './webauthnSupport'

export {
    WEBAUTHN_MESSAGES,
    type WebauthnErrorHandler,
    type WebauthnFailure,
    type WebauthnMessages,
    type WebauthnRequestOptionsJson,
} from './webauthnSupport'

export interface WebauthnOptions {
    /** Default `form[data-webauthn-options]`. */
    selector?: string
    messages?: Partial<WebauthnMessages>
    /** Shows a failure. Default: its message in the form's `[data-webauthn-error]`, unhidden. */
    onError?: WebauthnErrorHandler<HTMLFormElement>
    /**
     * Right before the form is submitted with the browser's answer. The native
     * `submit()` fires no `submit` event: release what waits for one here (a
     * leave-the-page confirmation…).
     */
    beforeSubmit?: (form: HTMLFormElement, context: ConnectContext) => void
}

/**
 * The passkey ceremonies of a form: on submit, ask the browser for a passkey
 * with the options of `data-webauthn-options` (JSON, binary values in
 * base64url, as WebAuthn servers send them),
 * write its answer as JSON in the form's `[data-webauthn-response]` field,
 * then submit the form.
 *
 * - `data-webauthn-action="register"`: a new passkey (`navigator.credentials.create()`)
 * - otherwise: a login or its second factor (`navigator.credentials.get()`)
 * - `data-webauthn-autostart`: also asks once the form is connected, without a
 *   click (a second factor page whose only factor is a passkey); not for a
 *   registration, which browsers only allow after a click
 *
 * A failure goes to `onError` (shown in the form's `[data-webauthn-error]` by
 * default). Options the ceremony cannot use (no challenge, or no user id to
 * register) are also reported through `app.reportError()`, and the browser is
 * not asked. Unmounting the form aborts a pending ceremony.
 */
export function webauthn({
    selector = 'form[data-webauthn-options]',
    messages = {},
    onError = showFailure,
    beforeSubmit,
}: WebauthnOptions = {}): Listener<HTMLFormElement> {
    const text = { ...WEBAUTHN_MESSAGES, ...messages }

    const listener: Listener<HTMLFormElement> = {
        selector,
        connect(form, context) {
            const { app } = context
            const controller = new AbortController()

            const run = async () => {
                hideFailure(form)
                if (!hasWebauthn()) {
                    onError(form, { reason: 'unsupported', message: text.unsupported }, context)
                    return
                }

                const register = form.dataset.webauthnAction === 'register'
                const options = readOptions(form.dataset.webauthnOptions, register)
                if (!options) {
                    onError(form, { reason: 'invalidOptions', message: text.invalidOptions }, context)
                    app.reportError(
                        new Error(
                            `The data-webauthn-options of the form are missing, not JSON, or without a challenge${register ? ' or a user id' : ''}.`
                        ),
                        { type: 'connect', listener, element: form }
                    )
                    return
                }

                try {
                    const credential = register
                        ? await navigator.credentials.create({
                              publicKey: decodeCreationOptions(options as CreationOptionsJson),
                              signal: controller.signal,
                          })
                        : await navigator.credentials.get({
                              publicKey: decodeRequestOptions(options as WebauthnRequestOptionsJson),
                              signal: controller.signal,
                          })

                    const field = form.querySelector<HTMLInputElement>('[data-webauthn-response]')
                    if (!(credential instanceof PublicKeyCredential) || !field) {
                        return
                    }
                    field.value = JSON.stringify(encodeCredential(credential))
                    beforeSubmit?.(form, context)
                    // The native submit() fires no submit event, so it does not ask again
                    form.submit()
                } catch (error) {
                    const failure = failureOf(error, register, text)
                    if (failure) {
                        onError(form, failure, context)
                    }
                }
            }

            const off = on(form, 'submit', (event) => {
                // Before any await: only a synchronous call cancels the submission
                event.preventDefault()
                run()
            })

            if (form.dataset.webauthnAutostart !== undefined && form.dataset.webauthnAction !== 'register') {
                run()
            }

            return () => {
                off()
                controller.abort()
            }
        },
    }

    return listener
}

/**
 * The options of `data-webauthn-options`, or `null` when the ceremony cannot
 * use them: missing, not JSON, without a challenge, or without a user id to register.
 */
function readOptions(
    json: string | undefined,
    register: boolean
): CreationOptionsJson | WebauthnRequestOptionsJson | null {
    let options: { challenge?: unknown; user?: { id?: unknown } } | null
    try {
        options = JSON.parse(json ?? '')
    } catch {
        return null
    }

    return typeof options?.challenge === 'string' && (!register || typeof options.user?.id === 'string')
        ? (options as CreationOptionsJson | WebauthnRequestOptionsJson)
        : null
}
