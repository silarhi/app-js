/*
 * This file is part of the @silarhi/app-js package.
 *
 * (c) SILARHI <dev@silarhi.fr>
 *
 * This source file is subject to the MIT license that is bundled
 * with this source code in the file LICENSE.
 */

import { on } from '../dom'
import { HttpError, sendJson } from '../http'
import type { ConnectContext, Listener } from '../types'
import {
    decodeRequestOptions,
    encodeCredential,
    failureOf,
    hasConditionalMediation,
    hasWebauthn,
    hideFailure,
    type RequestOptionsJson,
    showFailure,
    WEBAUTHN_MESSAGES,
    type WebauthnErrorHandler,
    type WebauthnMessages,
} from './webauthnSupport'

export interface PasskeyLoginOptions {
    /** Default `[data-passkey-login]`. */
    selector?: string
    messages?: Partial<WebauthnMessages>
    /** Shows a failure. Default: its message in the element's `[data-webauthn-error]`, unhidden. */
    onError?: WebauthnErrorHandler<HTMLElement>
    /** Once signed in, given the `location` the server answered. Default: `window.location.assign()`. */
    onSuccess?: (location: string, element: HTMLElement, context: ConnectContext) => void
}

/** `conditional`: the autofill of the email field; `modal`: the browser's own dialog, after a click */
type Mediation = 'conditional' | 'modal'

/**
 * Sign in with a passkey, no password: the login of web-auth's
 * `webauthn-symfony-bundle` firewall authenticator, or any server with the
 * same two URLs on the element.
 *
 * - `data-passkey-login-options`: POSTed `{}`, answers the request options (a
 *   fresh challenge, `allowCredentials: []`)
 * - `data-passkey-login-result`: POSTed the browser's answer, answers 2xx
 *   `{"location": "…"}` once signed in, 4xx when it refuses the passkey
 *
 * When the browser has passkey autofill, a conditional request starts on
 * connect: the user picks a passkey in the field with
 * `autocomplete="username webauthn"`. A click on `[data-passkey-login-button]`
 * (render it `hidden`: it is shown when the browser has WebAuthn) aborts that
 * request, then asks through the browser's dialog: for browsers without
 * autofill, and for security keys. Every request fetches fresh options.
 *
 * After the user acted (picked a passkey the server refused, closed the
 * dialog), the conditional request starts again. A conditional request that
 * fails before that (its options did not load) is reported through
 * `app.reportError()`, not shown, and not retried.
 *
 * Unmounting the element, `turbo:before-visit` and `turbo:before-cache` abort
 * the pending request; a page Turbo shows again connects a new one.
 */
export function passkeyLogin({
    selector = '[data-passkey-login]',
    messages = {},
    onError = showFailure,
    onSuccess = (location) => window.location.assign(location),
}: PasskeyLoginOptions = {}): Listener<HTMLElement> {
    const text = { ...WEBAUTHN_MESSAGES, ...messages }

    const listener: Listener<HTMLElement> = {
        selector,
        connect(element, context) {
            const optionsUrl = element.dataset.passkeyLoginOptions
            const resultUrl = element.dataset.passkeyLoginResult
            if (!optionsUrl || !resultUrl) {
                throw new Error('A passkey login needs its data-passkey-login-options and data-passkey-login-result.')
            }
            if (!hasWebauthn()) {
                return () => undefined
            }

            const button = element.querySelector<HTMLElement>('[data-passkey-login-button]')
            if (button) {
                button.hidden = false
            }

            let controller = new AbortController()
            // The browser refuses a new request until the aborted one has settled: each waits for the previous
            let pending: Promise<void> = Promise.resolve()

            /** One request; `true` once the user acted on it, so the conditional request may start again */
            const attempt = async (mediation: Mediation, signal: AbortSignal): Promise<boolean> => {
                let acted = mediation === 'modal'
                try {
                    const options = await sendJson<RequestOptionsJson>('POST', optionsUrl, {}, { signal })
                    const credential = await navigator.credentials.get({
                        publicKey: decodeRequestOptions(options as RequestOptionsJson),
                        mediation: mediation === 'conditional' ? 'conditional' : undefined,
                        signal,
                    })
                    if (!(credential instanceof PublicKeyCredential)) {
                        return acted
                    }
                    acted = true
                    hideFailure(element)
                    const result = await sendJson<{ location?: unknown }>(
                        'POST',
                        resultUrl,
                        encodeCredential(credential),
                        { signal }
                    )
                    onSuccess(
                        typeof result?.location === 'string' ? result.location : window.location.href,
                        element,
                        context
                    )

                    return false
                } catch (error) {
                    if (signal.aborted) {
                        return false
                    }
                    if (!acted) {
                        context.app.reportError(error, { type: 'connect', listener, element })
                        return false
                    }
                    const failure =
                        error instanceof HttpError && error.status >= 400 && error.status < 500
                            ? { reason: 'refused' as const, message: text.refused, error }
                            : failureOf(error, false, text)
                    if (failure) {
                        onError(element, failure, context)
                    }

                    return true
                }
            }

            const start = (mediation: Mediation) => {
                controller.abort()
                const current = new AbortController()
                controller = current
                pending = pending.then(async () => {
                    if (!current.signal.aborted && (await attempt(mediation, current.signal))) {
                        startConditional(current)
                    }
                })
            }

            /** The conditional request, unless `after` was replaced meanwhile (a click, an unmount) */
            const startConditional = (after: AbortController) => {
                hasConditionalMediation().then((available) => {
                    if (available && controller === after && !after.signal.aborted) {
                        start('conditional')
                    }
                })
            }

            const abort = () => controller.abort()
            const offs = [on(document, 'turbo:before-visit', abort), on(document, 'turbo:before-cache', abort)]
            if (button) {
                offs.push(
                    on(button, 'click', (event) => {
                        event.preventDefault()
                        hideFailure(element)
                        start('modal')
                    })
                )
            }

            startConditional(controller)

            return () => {
                for (const off of offs) {
                    off()
                }
                abort()
            }
        },
    }

    return listener
}
