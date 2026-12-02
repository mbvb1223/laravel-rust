import { Form } from '@inertiajs/react';

export default function Login() {
    return (
        <main className="mx-auto max-w-sm space-y-6 px-6 py-12 text-[#1b1b18]">
            <h1 className="text-2xl font-medium">Log in</h1>
            <Form action="/login" method="post" className="space-y-4">
                {({ errors, processing }) => (
                    <>
                        <div>
                            <input
                                type="email"
                                name="email"
                                placeholder="Email"
                                className="w-full rounded border p-2"
                            />
                            {errors.email && <p className="text-sm text-red-600">{errors.email}</p>}
                        </div>
                        <div>
                            <input
                                type="password"
                                name="password"
                                placeholder="Password"
                                className="w-full rounded border p-2"
                            />
                            {errors.password && <p className="text-sm text-red-600">{errors.password}</p>}
                        </div>
                        <button
                            type="submit"
                            disabled={processing}
                            className="rounded bg-[#1b1b18] px-4 py-2 text-white"
                        >
                            Log in
                        </button>
                    </>
                )}
            </Form>
        </main>
    );
}
