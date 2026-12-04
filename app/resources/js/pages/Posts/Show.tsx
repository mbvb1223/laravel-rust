import { Link, usePage } from '@inertiajs/react';

interface Props {
    post: { id: number; title: string; body: string; user_id: number; user: { name: string } };
    share_url: string;
}

interface SharedProps {
    auth: { user: { id: number } | null };
    [key: string]: unknown;
}

export default function Show({ post, share_url }: Props) {
    const { user } = usePage<SharedProps>().props.auth;

    return (
        <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 text-[#1b1b18]">
            <Link href="/posts" className="text-sm underline">
                ← All posts
            </Link>
            <h1 className="text-2xl font-medium">{post.title}</h1>
            <p className="text-sm text-[#706f6c]">by {post.user.name}</p>
            <p className="whitespace-pre-line">{post.body}</p>
            <p className="text-sm text-[#706f6c]">
                Share: <code>{share_url}</code>
            </p>
            {user?.id === post.user_id && (
                <div className="flex gap-4 text-sm">
                    <Link href={`/posts/${post.id}/edit`} className="underline">
                        Edit
                    </Link>
                    <Link href={`/posts/${post.id}`} method="delete" as="button" className="text-red-600 underline">
                        Delete
                    </Link>
                </div>
            )}
        </main>
    );
}
