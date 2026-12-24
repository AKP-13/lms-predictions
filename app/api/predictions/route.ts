import { auth } from '@/lib/auth';
import { fetchFplPickData, savePick } from '@/lib/picks';
import { Resend } from 'resend';

export async function POST(request: Request) {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) {
      return Response.json(
        { reason: 'Sign in to make a pick.' },
        { status: 401 }
      );
    }
    const userEmail = session.user?.email;
    const userName = session.user?.user_name || 'there';

    const body = await request.json().catch(() => null);
    const saved = await savePick({
      userId,
      request: {
        team: body?.team_selected,
        outcome: body?.result_selected,
        gameweek: body?.fpl_gw
      },
      fpl: await fetchFplPickData()
    });
    if (!saved.ok) {
      return Response.json({ reason: saved.reason }, { status: saved.status });
    }

    const { pick, gameNumber } = saved;

    if (userEmail) {
      // The pick is saved, so a failed email must not show the player an error.
      try {
        // Send email using Resend
        const resend = new Resend(process.env.AUTH_RESEND_KEY);

        // Resend returns an API error. It does not throw it.
        const { error } = await resend.emails.send({
          from: 'Last Player Standing <noreply@lmsiq.co.uk>',
          to: [userEmail],
          bcc: [process.env.NEXT_PUBLIC_MY_EMAIL_ADDRESS || ''],
          subject: 'Prediction Submitted',
          html: `
            <h2>Hey ${userName} 👋🏻</h2>
            <p>Your prediction for Game ${gameNumber}, Round ${pick.round} has been submitted!</p>
            <ul>
            <li><strong>Team:</strong> ${pick.team}</li>
            <li><strong>Outcome:</strong> ${pick.outcome}</li>
            <li><strong>Opponent:</strong> ${pick.opponent}</li>
            <li><strong>Location:</strong> ${pick.location}</li>
            </ul>

            <p>If you need to change your prediction, or that doesn't look right, please email <a href="mailto:${process.env.NEXT_PUBLIC_MY_EMAIL_ADDRESS}">${process.env.NEXT_PUBLIC_MY_EMAIL_ADDRESS}</a></p>
            `
        });
        if (error) throw error;
      } catch (error) {
        console.error('Failed to send the pick confirmation email:', error);
      }
    }

    return Response.json('success', { status: 201 });
  } catch (error) {
    console.log('error in POST /api/predictions', error);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
