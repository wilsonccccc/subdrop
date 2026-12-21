# Next.js Study Page Example

```tsx
import { StudyReader } from '@subdrop/react';

export default function Page({ doc }: { doc: any }) {
  return <StudyReader doc={doc} onSeek={(s) => console.log('seek', s)} />;
}
```
