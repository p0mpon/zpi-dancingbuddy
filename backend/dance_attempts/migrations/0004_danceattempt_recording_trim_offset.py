from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('dance_attempts', '0003_danceattempt_is_mirrored'),
    ]

    operations = [
        migrations.AddField(
            model_name='danceattempt',
            name='recording_trim_offset',
            field=models.FloatField(db_default=0.0, default=0.0),
        ),
    ]
