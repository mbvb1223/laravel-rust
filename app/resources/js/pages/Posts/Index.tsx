import { Link, usePage } from '@inertiajs/react';

interface Post {
    id: number;
    title: string;
    body: string;
    user: { name: string };
}

interface Props {
    posts: Post[];
}

interface SharedProps {
    auth: { user: { name: string } | null };
    [key: string]: unknown;
}

export default function Index({ posts }: Props) {
    const { user } = usePage<SharedProps>().props.auth;

    return (
        <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 text-[#1b1b18]">
            <div className="flex items-center justify-between">
                <h1 className="text-2xl font-medium">Posts</h1>
                {user ? (
                    <div className="flex gap-4">
                        <Link href="/posts/create" className="underline">
                            New post
                        </Link>
                        <Link href="/logout" method="post" as="button" className="underline">
                            Log out {user.name}
                        </Link>
                    </div>
                ) : (
                    <Link href="/login" className="underline">
                        Log in
                    </Link>
                )}
            </div>
            {posts.map((post) => (
                <article key={post.id}>
                    <h2 className="text-lg font-medium">{post.title}</h2>
                    <p className="text-sm text-[#706f6c]">by {post.user.name}</p>
                    <p className="text-[#706f6c]">{post.body}</p>
                </article>
            ))}
        </main>
    );
}
