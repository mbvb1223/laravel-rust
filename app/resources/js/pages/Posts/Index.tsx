import { Form, Link, usePage } from '@inertiajs/react';

interface Post {
    id: number;
    title: string;
    body: string;
    user_id: number;
    user: { name: string };
}

interface PaginationLink {
    url: string | null;
    label: string;
    active: boolean;
}

interface Paginator<T> {
    data: T[];
    links: PaginationLink[];
    total: number;
}

interface Props {
    posts: Paginator<Post>;
    filters: { search: string | null };
}

interface SharedProps {
    auth: { user: { id: number; name: string } | null };
    [key: string]: unknown;
}

export default function Index({ posts, filters }: Props) {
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
            <Form action="/posts" method="get" className="flex gap-2">
                <input
                    type="search"
                    name="search"
                    defaultValue={filters.search ?? ''}
                    placeholder="Search posts"
                    className="w-full rounded border p-2"
                />
                <button type="submit" className="rounded border px-4">
                    Search
                </button>
            </Form>
            <p className="text-sm text-[#706f6c]">{posts.total} posts</p>
            {posts.data.length === 0 && <p className="text-[#706f6c]">No posts found.</p>}
            {posts.data.map((post) => (
                <article key={post.id}>
                    <h2 className="text-lg font-medium">
                        <Link href={`/posts/${post.id}`} className="hover:underline">
                            {post.title}
                        </Link>
                    </h2>
                    <p className="text-sm text-[#706f6c]">by {post.user.name}</p>
                    <p className="text-[#706f6c]">{post.body}</p>
                    {user?.id === post.user_id && (
                        <div className="flex gap-4 text-sm">
                            <Link href={`/posts/${post.id}/edit`} className="underline">
                                Edit
                            </Link>
                            <Link
                                href={`/posts/${post.id}`}
                                method="delete"
                                as="button"
                                className="text-red-600 underline"
                            >
                                Delete
                            </Link>
                        </div>
                    )}
                </article>
            ))}
            <nav className="flex flex-wrap gap-2 text-sm">
                {posts.links.map((link, index) =>
                    link.url ? (
                        <Link
                            key={index}
                            href={link.url}
                            preserveScroll
                            className={link.active ? 'font-bold' : 'underline'}
                            dangerouslySetInnerHTML={{ __html: link.label }}
                        />
                    ) : (
                        <span key={index} className="text-[#706f6c]" dangerouslySetInnerHTML={{ __html: link.label }} />
                    ),
                )}
            </nav>
        </main>
    );
}
