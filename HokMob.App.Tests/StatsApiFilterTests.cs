using HokMob.App.Services;

namespace HokMob.App.Tests
{
    public class StatsApiFilterTests
    {
        [Fact]
        public void Build_PutsTheClausesInTheOrderTheStatsApiRequires()
        {
            var filter = StatsApiFilter.Build([
                "skaterFullName likeIgnoreCase \"%Connor McDavid%\"", ..StatsApiFilter.Seasons(20252026, 20262027),
                "gameTypeId=2", "franchiseId=25"
            ]);

            // As NHL.com's stats pages send it
            Assert.Equal("franchiseId=25 and gameTypeId=2 and seasonId<=20262027 and seasonId>=20252026 and " +
                         "skaterFullName likeIgnoreCase \"%Connor McDavid%\"", filter);
        }

        [Fact]
        public void Build_PutsAGoalieNameBeforeTheSeasons()
        {
            var filter = StatsApiFilter.Build([
                ..StatsApiFilter.Seasons(20262027), StatsApiFilter.PlayerName(true, "Igor Shesterkin")!, "gameTypeId=3"
            ]);

            Assert.Equal("gameTypeId=3 and goalieFullName likeIgnoreCase \"%Igor Shesterkin%\" and " +
                         "seasonId<=20262027 and seasonId>=20262027", filter);
        }

        [Fact]
        public void Build_PutsTheDraftAndDatesFirst()
        {
            Assert.Equal("draftRound=1 and draftYear=2015 and gameTypeId=2",
                StatsApiFilter.Build("gameTypeId=2", "draftYear=2015", "draftRound=1"));
            Assert.Equal("gameDate<=\"2026-12-14 23:59:59\" and gameDate>=\"2026-12-01\" and gameTypeId=2",
                StatsApiFilter.Build("gameTypeId=2", "gameDate>=\"2026-12-01\"", "gameDate<=\"2026-12-14 23:59:59\""));
        }

        [Fact]
        public void Seasons_IsARangeEvenForOneSeason()
        {
            Assert.Equal(new[] {"seasonId<=20262027", "seasonId>=20262027"}, StatsApiFilter.Seasons(20262027));
        }

        [Theory]
        [InlineData("Ryan O'Reilly", "skaterFullName likeIgnoreCase \"%Ryan O'Reilly%\"")]
        [InlineData(" Tim Stützle ", "skaterFullName likeIgnoreCase \"%Tim Stützle%\"")]
        [InlineData("J.T. Miller", "skaterFullName likeIgnoreCase \"%J.T. Miller%\"")]
        public void PlayerName_QuotesTheName(string name, string expected)
        {
            Assert.Equal(expected, StatsApiFilter.PlayerName(false, name));
        }

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        [InlineData("Bad \" Name")]
        [InlineData("100%")]
        [InlineData("Back\\slash")]
        public void PlayerName_RejectsANameItCannotQuote(string? name)
        {
            Assert.Null(StatsApiFilter.PlayerName(false, name));
        }
    }
}
