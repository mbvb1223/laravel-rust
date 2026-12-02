interface Props {
    name: string;
}

export default function Hello({ name }: Props) {
    return (
        <div className="flex min-h-screen items-center justify-center bg-white text-[#1b1b18]">
            <h1 className="text-2xl font-medium">Hello {name}</h1>
        </div>
    );
}
