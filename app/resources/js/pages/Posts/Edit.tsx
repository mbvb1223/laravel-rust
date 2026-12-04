import { Form } from '@inertiajs/react';

interface Props {
    post: { id: number; title: string; body: string };
}

export default function Edit({ post }: Props) {
    return (
        <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 text-[#1b1b18]">
            <h1 className="text-2xl font-medium">Edit post</h1>
            <Form action={`/posts/${post.id}`} method="put" className="space-y-4">
                {({ errors, processing }) => (
                    <>
                        <div>
                            <input
                                type="text"
                                name="title"
                                defaultValue={post.title}
                                className="w-full rounded border p-2"
                            />
                            {errors.title && <p className="text-sm text-red-600">{errors.title}</p>}
                        </div>
                        <div>
                            <textarea name="body" defaultValue={post.body} className="w-full rounded border p-2" />
                            {errors.body && <p className="text-sm text-red-600">{errors.body}</p>}
                        </div>
                        <button
                            type="submit"
                            disabled={processing}
                            className="rounded bg-[#1b1b18] px-4 py-2 text-white"
                        >
                            Save
                        </button>
                    </>
                )}
            </Form>
        </main>
    );
}
