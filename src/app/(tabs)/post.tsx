import { Redirect } from 'expo-router';

// Placeholder route for the "Post" tab. Pressing the tab opens /compose instead.
export default function PostTab() {
  return <Redirect href="/compose" />;
}
